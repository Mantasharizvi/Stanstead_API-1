# Stanstead R3 — structured blog editing
Based on R2 audited packages. Deploy all three projects together; existing database and environment configuration remain compatible. No reseeding required.

## Blog editing
Admin > Blogs > Add Blog / Edit > Content. Choose Manual fields or HTML code. Manual blocks: paragraph, section, banner, notice, facts, cards, list, steps, takeaways, table. Add, reorder or remove blocks; preview before saving. Card rows use `Label | Description`, list entries use one line each, tables use `|` between cells with the first row as headers. HTML input is parsed as it changes; simple headings, paragraphs, lists, tables and generated structured blocks become editable fields. Complex styled/nested HTML remains in editable HTML fragment blocks to avoid silently dropping layout. HTML mode saves original sanitized HTML; manual mode saves structured blocks and backend-generated sanitized HTML. Existing content is not rewritten for metadata-only edits. Title and SEO/excerpt fields can be populated from HTML when empty. Featured images and gallery remain in Media tab.

## API
Existing POST /api/admin/blogs and PUT /api/admin/blogs/:id accept JSON or multipart. Send `contentBlocks` as array (JSON) or JSON-string (multipart) for structured mode; send `content` for raw HTML mode. Structured blocks take precedence if both are present. Fields: type, title, body, items, html (strings). GET detail returns content and contentBlocks. Old articles remain compatible. Public website CSS adds scoped article block styles. DELETE /api/auth/profile and /api/auth/me are unchanged; delete profile control removed from admin header only.

## Setup
Reuse R2 .env files. Run npm ci and npm run dev in each project; backend npm test, admin/website npm run build for local verification. Use same MongoDB as before.

## R3 verification
145 JS/JSX/MJS files parsed with TypeScript parser, zero parse diagnostics. Four new standalone Node tests passed for structured rendering, escaping, validation and semantic markup. Backend dependency install offline failed (ENOTCACHED); full Express integration suite, browser HTML import, frontend production builds and live services were not rerun. Existing R2 test report is historical, not a new R3 result. Shared CSS applies to management tables, cards and dialogs; individual screens were not visually tested in a browser. Arbitrary HTML cannot always be mapped losslessly into plain fields; fallback preserves complex markup subject to backend sanitizer. No immigration policy facts were added from the screenshot.
