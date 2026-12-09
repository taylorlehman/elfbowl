import SwiftUI
import UIKit
import WebKit

struct GameContainerView: UIViewControllerRepresentable {
    func makeUIViewController(context: Context) -> GameViewController {
        return GameViewController()
    }

    func updateUIViewController(_ uiViewController: GameViewController, context: Context) {}
}

final class GameViewController: UIViewController, WKScriptMessageHandler, WKNavigationDelegate {
    private let server = LocalWebServer()
    private var webView: WKWebView!
    private var hasLoadedInitialPage = false

    private let lightFeedback = UIImpactFeedbackGenerator(style: .light)
    private let mediumFeedback = UIImpactFeedbackGenerator(style: .medium)
    private let heavyFeedback = UIImpactFeedbackGenerator(style: .heavy)
    private let notificationFeedback = UINotificationFeedbackGenerator()

    override var prefersStatusBarHidden: Bool { true }
    override var prefersHomeIndicatorAutoHidden: Bool { true }
    override var supportedInterfaceOrientations: UIInterfaceOrientationMask { .landscape }
    override var preferredInterfaceOrientationForPresentation: UIInterfaceOrientation { .landscapeRight }

    override func viewDidLoad() {
        super.viewDidLoad()
        view.backgroundColor = .black

        lightFeedback.prepare()
        mediumFeedback.prepare()
        heavyFeedback.prepare()
        notificationFeedback.prepare()

        let config = WKWebViewConfiguration()
        config.allowsInlineMediaPlayback = true
        config.mediaTypesRequiringUserActionForPlayback = []
        config.userContentController.add(self, name: "haptics")

        let prefs = WKWebpagePreferences()
        prefs.allowsContentJavaScript = true
        config.defaultWebpagePreferences = prefs

        webView = WKWebView(frame: view.bounds, configuration: config)
        webView.autoresizingMask = [.flexibleWidth, .flexibleHeight]
        webView.isOpaque = false
        webView.backgroundColor = .black
        webView.scrollView.backgroundColor = .black
        webView.scrollView.isScrollEnabled = false
        webView.scrollView.bounces = false
        webView.scrollView.contentInsetAdjustmentBehavior = .never
        webView.navigationDelegate = self
        view.addSubview(webView)

        NotificationCenter.default.addObserver(
            self,
            selector: #selector(handleWillEnterForeground),
            name: UIApplication.willEnterForegroundNotification,
            object: nil
        )

        loadGame()
    }

    override func viewDidAppear(_ animated: Bool) {
        super.viewDidAppear(animated)
        UIApplication.shared.isIdleTimerDisabled = true
    }

    override func viewWillDisappear(_ animated: Bool) {
        super.viewWillDisappear(animated)
        UIApplication.shared.isIdleTimerDisabled = false
    }

    deinit {
        NotificationCenter.default.removeObserver(self)
        webView?.configuration.userContentController.removeScriptMessageHandler(forName: "haptics")
        server.stop()
    }

    private func loadGame() {
        if let url = server.start() {
            hasLoadedInitialPage = true
            webView.load(URLRequest(url: url))
        }
    }

    @objc private func handleWillEnterForeground() {
        UIApplication.shared.isIdleTimerDisabled = true
        if server.port == 0 {
            _ = server.start()
        }
        if !hasLoadedInitialPage {
            loadGame()
        }
    }

    func webViewWebContentProcessDidTerminate(_ webView: WKWebView) {
        hasLoadedInitialPage = false
        loadGame()
    }

    func userContentController(_ userContentController: WKUserContentController, didReceive message: WKScriptMessage) {
        guard message.name == "haptics", let kind = message.body as? String else { return }
        DispatchQueue.main.async { [weak self] in
            guard let self = self else { return }
            switch kind {
            case "tap":
                self.lightFeedback.impactOccurred()
                self.lightFeedback.prepare()
            case "crash":
                self.mediumFeedback.impactOccurred()
                self.mediumFeedback.prepare()
            case "heavy":
                self.heavyFeedback.impactOccurred()
                self.heavyFeedback.prepare()
            case "strike":
                self.notificationFeedback.notificationOccurred(.success)
                self.notificationFeedback.prepare()
            default:
                break
            }
        }
    }
}
