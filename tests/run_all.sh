#!/bin/sh
# Runs every headless physics test. The browser check is separate: see tests/browser_realtime.py.
cd "$(dirname "$0")" || exit 1
fail=0
for t in api collisions ground energy rest settle framerate tunnel tuning predict; do node $t.mjs > /tmp/physics_test_$t.log 2>&1 || fail=1; tail -1 /tmp/physics_test_$t.log; done
[ $fail = 0 ] && echo "ALL HEADLESS TESTS PASSED" || echo "SOME TESTS FAILED (see /tmp/physics_test_*.log)"
exit $fail
