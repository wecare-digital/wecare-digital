# Nano Climate: suggested UI improvements

Items 3 and 4 (tabular numerals only) and the item 8 overflow checks at the CSS level are implemented. The rest are recommendations for a follow-up because they change layout, markup or behavior.

1. Collapse "Conditions", "More weather conditions" and "Next 24 hours" into one tabbed card (Now, Hourly, Daily) to shorten the page.
2. Add a sticky section index (Current, Hourly, Forecast, History) on desktop and a bottom sheet on mobile.
3. Make the 24-hour highlights a single horizontally scrollable strip on narrow screens instead of stacked rows.
4. Use one number style (tabular, 17px data rung) for every reading, and one meta style (14px) for every label.
5. Replace the History range pills with a segmented control that matches the Air / Weather mode switch.
6. Show a skeleton state for each card so loading does not shift the layout.
7. World time and Currency are retired. The tools area now holds only the historical report offer, so no "Tools" grouping is needed.
8. Run a visual regression pass at 320, 375, 700 and 1024 px widths with long place names and long translations.
