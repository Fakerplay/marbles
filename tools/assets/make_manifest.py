#!/usr/bin/env python3
# Kept so that the old command still works: the manifest is now written by the asset pipeline together with the files it lists.
#   python3 tools/assets/make_manifest.py [--check]   ==   python3 tools/assets/build_assets.py [--check]
import os,sys
sys.path.insert(0,os.path.dirname(os.path.abspath(__file__)))
import build_assets
build_assets.main()
