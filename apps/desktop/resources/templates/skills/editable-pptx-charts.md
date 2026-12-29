---
schemaVersion: 1
name: editable-pptx-charts
description: >
  Defines the editable data-pptx-chart JSON contract for bar, line, and pie
  charts inside slide decks exported to PowerPoint. Load when slides include
  charts that should remain editable in PPTX exports.
aliases: [pptx-charts, data-pptx-chart, editable-charts]
dependencies: []
validationHints:
  - each editable slide chart container carries valid data-pptx-chart JSON matching the rendered marks
  - pie and donut charts use one nonnegative series with integer holeSize 10-90 when donut
trigger:
  providers: ['*']
  scope: system
disable_model_invocation: false
user_invocable: true
---

# Editable PPTX Charts (`data-pptx-chart`)

When a slide deck contains a bar, line, or pie/donut chart that may be exported
as editable PowerPoint, attach a `data-pptx-chart` JSON attribute to the chart's
SVG or enclosing container and draw the visible chart from the **exact same**
data and palette.

## Schema Contract

```jsx
const chart = {
  type: 'bar', // 'bar' | 'line' | 'pie'
  labels: ['Q1', 'Q2', 'Q3', 'Q4'],
  series: [{ name: 'Revenue ($M)', values: [12, 18, 21, 27] }],
  colors: ['#28665c'], // optional RGB hex strings (per series, or per slice for pie)
  barDirection: 'vertical', // 'vertical' (default) | 'horizontal' (bar only)
  showLegend: false, // set false when a separate DOM legend is already visible
  showValue: true, // numeric labels on bars/lines; category/percent labels on pies
  // holeSize: 55, // donut only (type: 'pie'): integer between 10 and 90 (percent)
};

<div data-pptx-chart={JSON.stringify(chart)} aria-label="Quarterly revenue">
  {/* Render the visible SVG chart from chart.labels, chart.series, and chart.colors. */}
</div>
```

## Validation Rules

- `type` must be `'bar'`, `'line'`, or `'pie'`.
- `labels` must be a non-empty array of strings.
- `series` must be a non-empty array of `{ name, values }` objects where `name`
  is non-empty and `values` contains finite numbers matching `labels.length`.
- A `pie` chart must have **one** series with nonnegative values. For a donut,
  use `type: 'pie'` with integer `holeSize` between `10` and `90`.
- For horizontal bars, set `type: 'bar'` and `barDirection: 'horizontal'`.
- Keep `colors`, `showLegend`, `showValue`, and donut hole ratio consistent
  between the rendered SVG and the `data-pptx-chart` metadata.
- For researched decks, `data-research-values` preserves evidence traceability
  but does **not** replace `data-pptx-chart`.
