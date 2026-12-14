# PDF report (`public/js/report.js`)

## Approach (decision D2)

PDF libraries break Arabic letter shaping. So each page is built as HTML, captured with
**html2canvas** (renders Arabic correctly with the page font), and packed into **jsPDF** as JPEG.

- html-to-image was tried and lost the font.
- Trade-offs: text is not selectable; files are ~1-2 MB; needs internet (CDN libraries + map tiles).
- Generated only when the user presses the button; a full-screen progress overlay shows the steps.

## Page building

- A4 = 794 x 1123 CSS px, rendered at scale 2. Content is a list of blocks flowed onto pages.
- A block that doesn't fit moves to the next page; headings never sit alone at a page bottom.

## Traps - read before restyling

- **`.rp-body > * {flex-shrink:0}` is essential** (`report.js:212`). Without it, blocks shrink and
  content is silently clipped (finding F2).
- html2canvas draws this font **~5 px lower** than the layout. The report CSS compensates with
  asymmetric padding and `top` nudges on chips (finding F1).
- Inline SVGs need explicit colours - no `currentColor`, no CSS variables.
- Photos use `background-image: cover`, because html2canvas ignores `object-fit`.

## Content, in order

1. Green cover band (logo, «تقرير مسح شارع», big street name, road dashes)
2. Meta grid: date, period, surveyor, length, area, start coordinates
3. Score card: ring, band, summary, yes/no/na counts
4. Criteria table with bars and the scoring method
5. Static satellite map of the stretch, drawn on a canvas from Esri tiles, start/end dots
6. Interventions, «كيف تعرف أنه نجح», advice, partners
7. All 41 answers per criterion, with photo counts
8. Notes, then the photo appendix (2 per row with criterion, question and answer)

Every page: header (logo, title, street) and footer (page X of Y, generated date).
Filename: `تقرير-مسار-<street>-<yyyy-mm-dd>.pdf`.
