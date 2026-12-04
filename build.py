#!/usr/bin/env python3
# Builds the page from src/. site/ is the local test build (three.js from ./three); dist/ is what gets published (three.js from the CDN).
import os,shutil
D=os.path.dirname(os.path.abspath(__file__));s=open(D+'/src/main.js').read();head=open(D+'/src/head.html').read()
def build(imap):return head+'<script type="importmap">'+imap+'</script>\n<script type="module">\n'+s+'\n</script>\n</body></html>\n'
os.makedirs(D+'/site',exist_ok=True);os.makedirs(D+'/dist',exist_ok=True)
open(D+'/site/index.html','w').write(build('{"imports":{"three":"./three/build/three.module.js","three/addons/":"./three/examples/jsm/"}}'))
open(D+'/dist/index.html','w').write(build('{"imports":{"three":"https://cdn.jsdelivr.net/npm/three@0.160.0/build/three.module.js","three/addons/":"https://cdn.jsdelivr.net/npm/three@0.160.0/examples/jsm/"}}'))
for f in os.listdir(D+'/src'):
    if f.endswith('.js') and f!='main.js':
        shutil.copy(D+'/src/'+f,D+'/site/'+f);shutil.copy(D+'/src/'+f,D+'/dist/'+f)
print('built',D)
