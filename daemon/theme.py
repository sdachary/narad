"""The narad palette - one source of truth for every surface.

Both the text dashboard (daemon/webui.py) and the command center
(daemon/center.py) render these variables, so a theme change is one edit.
"""

TOKENS_CSS = """/* palette - shared by every narad surface */
:root{
  --bg:#030712; --panel:#05101a; --line:#0e1f2e; --line-strong:#153045;
  --fg:#e8f4f8; --muted:#6b9ba8; --faint:#3d6b78;
  --ok:#00f5c4; --err:#ff3366; --run:#ffaa00; --info:#00d4ff;
  --purple:#bb86fc; --amber:#ffb800; --cyan:#00ffff;
  --selection:rgba(0,212,255,.28); --focus:#00d4ff;
  --sans:ui-sans-serif,-apple-system,"Segoe UI",Roboto,Helvetica,Arial,sans-serif;
  --mono:ui-monospace,"SF Mono","JetBrains Mono","Cascadia Code",Menlo,Consolas,monospace;
  color-scheme:dark;
}
/* light theme - the toggle sets data-theme on <html>, so the variables must follow it */
:root[data-theme="light"]{
  --bg:#f0f4f8; --panel:#ffffff; --line:#d0d8e0; --line-strong:#a8b8c8;
  --fg:#081820; --muted:#486878; --faint:#7898a8;
  --ok:#00a878; --err:#cc0033; --run:#cc7700; --info:#0078aa;
  --purple:#8844cc; --amber:#cc8800; --cyan:#0088aa;
  --selection:rgba(0,120,170,.22); --focus:#0078aa;
  color-scheme:light;
}
"""
