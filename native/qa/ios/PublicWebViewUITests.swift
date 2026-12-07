import XCTest

// Attach to the independent public app UI-test target. Run only in isolated QA.
final class PublicWebViewUITests: XCTestCase {
    func testMenuAndKeyboard() throws {
        let app = XCUIApplication()
        app.launch()
        let web = app.webViews.firstMatch
        XCTAssertTrue(web.waitForExistence(timeout: 20))
        let menu = web.buttons["Open navigation"]
        XCTAssertTrue(menu.waitForExistence(timeout: 15))
        menu.tap()
        let search = web.descendants(matching: .any).matching(identifier: "Search navigation").firstMatch
        XCTAssertTrue(search.waitForExistence(timeout: 10))
        search.tap()
        XCTAssertTrue(app.keyboards.firstMatch.waitForExistence(timeout: 10))
        search.typeText("Visa")
        XCTAssertTrue(web.links.matching(NSPredicate(format: "label CONTAINS[c] %@", "Visa")).firstMatch.waitForExistence(timeout: 10))
        let attachment = XCTAttachment(screenshot: app.screenshot())
        attachment.lifetime = .keepAlways
        add(attachment)
    }
    func testColdLaunch() throws {
        measure(metrics: [XCTApplicationLaunchMetric()]) {
            let app = XCUIApplication()
            app.launch()
            XCTAssertTrue(app.webViews.firstMatch.waitForExistence(timeout: 20))
            app.terminate()
        }
    }
}
