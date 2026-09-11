# @ghostid/theme-reference

An optional, illustrative stylesheet for `@ghostid/vue`. It is never imported by the headless package.

Import `@ghostid/theme-reference/theme.css`, then place `data-ghostid-theme="light"` or `"dark"` on a consumer-owned ancestor. Optional `data-accent="blue|violet|rust"` variants retain AA text/action contrast. All rules are scoped beneath that attribute and use only local/system fonts.
