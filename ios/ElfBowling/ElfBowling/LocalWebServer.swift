import Foundation
import Network

/// Lightweight loopback HTTP server serving the bundled WebApp folder and proxying
/// `/__/firebase/init.json` from taylorlehman.com so Firebase Analytics & Firestore
/// work inside WKWebView with zero hardcoded secrets in the iOS binary.
final class LocalWebServer {
    private var listener: NWListener?
    private let queue = DispatchQueue(label: "com.taylorlehman.elfbowl.webserver", qos: .userInitiated)
    private let webRoot: URL?
    private(set) var port: UInt16 = 0
    private var cachedFirebaseInitData: Data?

    init() {
        if let resURL = Bundle.main.resourceURL {
            let webDir = resURL.appendingPathComponent("WebApp", isDirectory: true)
            if FileManager.default.fileExists(atPath: webDir.path) {
                self.webRoot = webDir
            } else {
                self.webRoot = resURL
            }
        } else {
            self.webRoot = nil
        }
    }

    var baseURL: URL? {
        guard port > 0 else { return nil }
        return URL(string: "http://127.0.0.1:\(port)/index.html")
    }

    @discardableResult
    func start() -> URL? {
        if let existing = baseURL, listener?.state == .ready {
            return existing
        }

        stop()

        let params = NWParameters.tcp
        params.allowLocalEndpointReuse = true

        guard let nwListener = try? NWListener(using: params, on: .any) else {
            return nil
        }
        self.listener = nwListener

        let sem = DispatchSemaphore(value: 0)
        var signaled = false

        nwListener.stateUpdateHandler = { [weak self] state in
            guard let self = self else { return }
            switch state {
            case .ready:
                if let assignedPort = nwListener.port?.rawValue {
                    self.port = assignedPort
                }
                if !signaled {
                    signaled = true
                    sem.signal()
                }
            case .failed, .cancelled:
                self.port = 0
                if !signaled {
                    signaled = true
                    sem.signal()
                }
            default:
                break
            }
        }

        nwListener.newConnectionHandler = { [weak self] conn in
            self?.handleConnection(conn)
        }

        nwListener.start(queue: queue)
        _ = sem.wait(timeout: .now() + 2.0)
        return baseURL
    }

    func stop() {
        listener?.cancel()
        listener = nil
        port = 0
    }

    private func handleConnection(_ connection: NWConnection) {
        connection.start(queue: queue)
        receiveRequest(on: connection, buffer: Data())
    }

    private func receiveRequest(on connection: NWConnection, buffer: Data) {
        connection.receive(minimumIncompleteLength: 1, maximumLength: 65536) { [weak self] data, _, isComplete, error in
            guard let self = self else { return }
            var acc = buffer
            if let data = data {
                acc.append(data)
            }
            if let headerEnd = acc.range(of: Data("\r\n\r\n".utf8)) {
                let headerData = acc[..<headerEnd.lowerBound]
                let headerString = String(data: headerData, encoding: .utf8) ?? ""
                self.routeRequest(headerString, on: connection)
                return
            }
            if isComplete || error != nil || acc.count > 131072 {
                self.sendResponse(on: connection, status: "400 Bad Request", contentType: "text/plain", body: Data("Bad Request".utf8))
                return
            }
            self.receiveRequest(on: connection, buffer: acc)
        }
    }

    private func routeRequest(_ rawHeader: String, on connection: NWConnection) {
        let firstLine = rawHeader.split(separator: "\r\n", maxSplits: 1).first ?? ""
        let parts = firstLine.split(separator: " ")
        guard parts.count >= 2 else {
            sendResponse(on: connection, status: "400 Bad Request", contentType: "text/plain", body: Data())
            return
        }
        let method = String(parts[0]).uppercased()
        let rawTarget = String(parts[1])
        guard method == "GET" || method == "HEAD" else {
            sendResponse(on: connection, status: "405 Method Not Allowed", contentType: "text/plain", body: Data())
            return
        }

        let cleanPath = rawTarget.split(separator: "?", maxSplits: 1).first.map(String.init) ?? "/"
        if cleanPath == "/__/firebase/init.json" {
            serveFirebaseInit(headOnly: method == "HEAD", on: connection)
            return
        }

        serveStaticFile(path: cleanPath, headOnly: method == "HEAD", on: connection)
    }

    private func serveFirebaseInit(headOnly: Bool, on connection: NWConnection) {
        if let cached = cachedFirebaseInitData {
            sendResponse(
                on: connection,
                status: "200 OK",
                contentType: "application/json; charset=utf-8",
                body: headOnly ? Data() : cached
            )
            return
        }

        guard let remoteURL = URL(string: "https://taylorlehman.com/__/firebase/init.json") else {
            sendResponse(on: connection, status: "404 Not Found", contentType: "application/json", body: Data("{}".utf8))
            return
        }

        var req = URLRequest(url: remoteURL, cachePolicy: .reloadIgnoringLocalCacheData, timeoutInterval: 4.0)
        req.httpMethod = "GET"

        URLSession.shared.dataTask(with: req) { [weak self] data, resp, err in
            guard let self = self else { return }
            if err == nil,
               let httpResp = resp as? HTTPURLResponse,
               (200...299).contains(httpResp.statusCode),
               let data = data,
               !data.isEmpty {
                self.queue.async {
                    self.cachedFirebaseInitData = data
                }
                self.sendResponse(
                    on: connection,
                    status: "200 OK",
                    contentType: "application/json; charset=utf-8",
                    body: headOnly ? Data() : data
                )
            } else {
                self.sendResponse(
                    on: connection,
                    status: "404 Not Found",
                    contentType: "application/json; charset=utf-8",
                    body: headOnly ? Data() : Data("{}".utf8)
                )
            }
        }.resume()
    }

    private func serveStaticFile(path: String, headOnly: Bool, on connection: NWConnection) {
        guard let root = webRoot else {
            sendResponse(on: connection, status: "500 Internal Server Error", contentType: "text/plain", body: Data())
            return
        }

        var relative = path == "/" ? "index.html" : path.trimmingCharacters(in: CharacterSet(charactersIn: "/"))
        if relative.isEmpty { relative = "index.html" }
        relative = relative.removingPercentEncoding ?? relative

        let resolved = root.appendingPathComponent(relative).standardizedFileURL
        let rootStd = root.standardizedFileURL.path
        guard resolved.path.hasPrefix(rootStd) else {
            sendResponse(on: connection, status: "403 Forbidden", contentType: "text/plain", body: Data())
            return
        }

        guard let fileData = try? Data(contentsOf: resolved) else {
            sendResponse(on: connection, status: "404 Not Found", contentType: "text/plain", body: Data("Not Found".utf8))
            return
        }

        let mime = mimeType(for: resolved.pathExtension.lowercased())
        sendResponse(
            on: connection,
            status: "200 OK",
            contentType: mime,
            body: headOnly ? Data() : fileData,
            extraHeaders: ["Cache-Control": "no-store"]
        )
    }

    private func mimeType(for ext: String) -> String {
        switch ext {
        case "html", "htm": return "text/html; charset=utf-8"
        case "css": return "text/css; charset=utf-8"
        case "js", "mjs": return "application/javascript; charset=utf-8"
        case "json": return "application/json; charset=utf-8"
        case "png": return "image/png"
        case "jpg", "jpeg": return "image/jpeg"
        case "svg": return "image/svg+xml"
        case "wav": return "audio/wav"
        default: return "application/octet-stream"
        }
    }

    private func sendResponse(
        on connection: NWConnection,
        status: String,
        contentType: String,
        body: Data,
        extraHeaders: [String: String] = [:]
    ) {
        var headerLines = [
            "HTTP/1.1 \(status)",
            "Content-Type: \(contentType)",
            "Content-Length: \(body.count)",
            "Connection: close",
            "Access-Control-Allow-Origin: *"
        ]
        for (k, v) in extraHeaders {
            headerLines.append("\(k): \(v)")
        }
        let headerString = headerLines.joined(separator: "\r\n") + "\r\n\r\n"
        var packet = Data(headerString.utf8)
        packet.append(body)

        connection.send(content: packet, completion: .contentProcessed { _ in
            connection.cancel()
        })
    }
}
