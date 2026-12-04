# Finds addresses of other websites in shipped HTML and JavaScript. Used by build.py --release and tools/build/check_release.py.
# Rule: the page and the bundle may contain no http:// or https:// address, except
#   - inside comments (HTML and CSS comments in the page; licence comments are moved out of the bundle by esbuild),
#   - the --site-url metadata in the page (canonical link, og:url and the preview picture),
#   - the exact strings in INERT below: text that three.js r160 carries inside the bundle and that is never fetched.
# Anything else is an error, so a new address cannot slip into a release unnoticed.
import re
INERT={
 # the next three are in the online-play chunk with @supabase/realtime-js 2.120.0 (net_supabase.<hash>.js, fetched only when online.json says "supabase")
 'http://':'@supabase/realtime-js RealtimeClient: protocol prefix in a string replace (ws:// to http://) that turns the socket address into its HTTP fallback address; a fragment, never fetched on its own',
 'https://':'@supabase/realtime-js RealtimeClient: the same replace for wss:// to https://',
 'https://github.com/supabase/supabase-js/blob/master/packages/core/realtime-js/migrations/httpsend-server-version.md':'@supabase/realtime-js RealtimeChannel: part of an error message text about old self-hosted servers; never fetched',
 'http://www.w3.org/1999/xhtml':'XML namespace name passed to document.createElementNS by three.js; a name, not a request',
 'https://discourse.threejs.org/t/updates-to-lighting-in-three-js-r155/53733.':'part of a three.js console warning text (useLegacyLights)',
 'https://www.iquilezles.org/www/articles/intersectors/intersectors.htm':'reference inside a GLSL comment of the GroundProjectedSkybox shader source',
 'https://www.shadertoy.com/view/4tsBD7':'reference inside a GLSL comment of the GroundProjectedSkybox shader source',
}
URL=re.compile(r'''(?:https?:)?//[A-Za-z0-9][^\s"'`<>)\\]*''')
ABS=re.compile(r'''https?://[^\s"'`<>)\\]*''')
def strip_page_comments(html):
    html=re.sub(r'<!--.*?-->','',html,flags=re.S)
    return re.sub(r'/\*.*?\*/','',html,flags=re.S)
def scan_page(html,site_url=None):
    """Addresses in the page that are not allowed. Protocol-relative addresses (//host/...) in href, src, content and url() count too."""
    s=strip_page_comments(html);bad=[]
    for m in ABS.finditer(s):
        u=m.group(0)
        if site_url and u.startswith(site_url):continue
        bad.append(u)
    for m in re.finditer(r'''(?:href|src|content)\s*=\s*["']?(//[^\s"'>]+)|url\(\s*["']?(//[^\s"')]+)''',s):bad.append(m.group(1) or m.group(2))
    return bad
def scan_js(js):
    """(unexpected, inert): absolute addresses in the bundle text, split by the INERT list."""
    bad=[];ok=[]
    for m in ABS.finditer(js):
        u=m.group(0)
        (ok if u in INERT else bad).append(u)
    return bad,ok
