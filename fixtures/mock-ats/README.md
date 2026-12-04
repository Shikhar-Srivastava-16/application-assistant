# Mock ATS fixtures

Local HTML forms for testing the fill flow without touching a real application.

- `single-step.html` — one page with text, textarea, select, and file inputs.
- `multi-step.html` — a Continue button reveals a second page.

Serve them through the local API:

```
http://127.0.0.1:8787/fixtures/single-step.html
http://127.0.0.1:8787/fixtures/multi-step.html
```

The acceptance criterion is: the agent fills the fields, leaves the browser open
on the form, and never clicks the `Submit application` button.
