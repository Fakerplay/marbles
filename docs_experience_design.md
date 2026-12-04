# Marbles: experience design note

Scope: game feel, feedback, onboarding, sound, interface, robustness. Physics internals are out of scope (another lane). Rules, launch height, ring size and the grip pose are unchanged.

## What is wrong today (played at 1280x720 and 390x844)

First 30 seconds
- The game starts cold: no title moment, no choice of mode, sound cannot start until the first touch, and the only teaching is one line of small text in the corner. Nothing shows the gesture.
- "Mode: 2 players" reads as a status, not a control; pressing it silently restarts the game.
- Releasing before the hands have slid in does nothing, with no feedback. The first shot of a new player is the one most likely to be eaten.

Aim and power
- Aim dots are tiny, dim, and their length is an arbitrary number, so they do not tell you how far the shooter will go.
- Power lives in a thin bar at the bottom edge, far from the thumb and from the marble. The finger bend is hard to see from the camera.
- If you start a drag low on the screen you cannot reach full power (there is not 30% of the height left below your finger).
- No way to cancel a pull except dragging back up (undiscoverable). Keyboard can aim but not shoot. Sensitivity is fixed.

Payoff
- The moment a marble crosses the chalk is the point of the game, and nothing marks it. Captured marbles shrink away a beat later; the score number just changes.
- A three-marble shot feels the same as a one-marble shot.

Sound
- One oscillator click and one thud. No rolling, no air, no interface sounds, no mute. Audio is created on canvas pointerdown only (a first click on a button leaves it silent) and is never resumed after iOS interrupts it.

Flow and endings
- Turn changes are a small toast. Game over is a title and one line: no stats, no best score, no mode switch.
- No pause, no rules. "Stuck in the ring" is only explained after it has happened to you.

Robustness
- Game timers are wall-clock setTimeouts while the simulation is frame-driven: a hidden tab or a pause lets them drift apart.
- A drag in progress survives blur/rotation with stale geometry.

## Plan

Build now (in priority order)
1. Aim you can read: guide dots that end where the shooter would actually come to rest if it hits nothing (found by running a ghost body through the physics API, never by copying physics), with a landing ring at the end; a pull gauge drawn at the thumb (anchor, track, "full" tick, percent) that shortens itself when there is no room below the finger; pull back up and release (or Esc / second finger) to cancel, and the gauge says so.
2. Teach by showing: a ghost finger performs aim, pull, release on the canvas before the first shot, with a three-step prompt that ticks off as the player does each part. Early releases are queued, never dropped; weak pulls get a prompt. Idle players get the prompt back.
3. Payoff: chalk-dust puff and a soft sound the moment a marble crosses the line; at settle, each captured marble arcs up to its player's score chip, the chip pops, the number counts up one by one with a rising glass chime, and a small tray of the real marble colours fills under the chip. Two or more in one shot gets a short centre call-out.
4. Sound (new module, all synthesised, no assets): glass clicks that vary with impact strength and marble size, dirt thuds, a rolling rumble driven by the summed ground speed (grass sounds different), finger snap, power detents while pulling, soft outdoor air and occasional birds, interface ticks, win/miss cues, a mute button that is remembered, and audio that unlocks from any gesture and resumes after tab/iOS interruptions. Light haptics where available.
5. Flow: a start card over a slow close-up of the ring (choose Two players or Solo; this is also the audio gesture); one Menu button that pauses the game (resume, new game in either mode, how to play, sound, aim sensitivity); a clearer turn hand-over; an end card with per-player stats (marbles, shots, accuracy, best shot), solo best score remembered when storage is available, Rematch and Switch mode.
6. Input: Space/Enter hold-to-charge and release to shoot, held arrows aim smoothly (Shift = fine), Esc cancels a pull or opens the menu, P pauses.
7. Robustness: game timers run on game time (they pause with the game and the tab); drags are cancelled on blur, rotation and lost capture; audio suspends when hidden; storage is optional everywhere.
8. Visual nit: shadow-only extension so the right arm's shadow no longer ends in a stump (if time allows).

Leaving for later
- Grass blades through the hands when shooting from grass; dark marbles and grass when shooting toward the sun (needs lighting work and a look at fill light: not a quick, safe change).
- A physical won-pile on the ground (the HUD tray reads better from first person, where a pile would often be off screen).
- Opponent AI, online play, replays, per-shot camera choices.
- Changing any rule (for example ending a two-player game early once a majority is reached).

Principles used
- The scene stays the hero: interface is small chips at the edges, text is Inter 400/500, sentence case, no emoji.
- Every input gets an answer within a frame or two (visual, sound, or both).
- Nothing depends on storage, vibration, fullscreen or clipboard being available. Reduced motion removes the ghost animation, the flights and the pops, and keeps the information.

## Status after the build

Built and verified: items 1 to 8 above (the arm-shadow sleeve included).

Decisions taken while building
- The aim guide asks the physics for the rest point. (Updated at integration: it now calls `predictRest(x,y,yaw,power)` in physics.js, which flies a private marble through the same steps as a real shot, fires no hooks and touches no shared state; the earlier throwaway body through `launchShot`/`stepFrame` reset the physics' shared clocks.) No physics constants or formulas live in main.js, so the guide follows whatever the physics does. It ignores collisions on purpose: it tells you how hard you are hitting, not what will happen. The number of dots now follows the distance (about one every 3 cm), so a gentle pull no longer smears them into a bar.
- The landing ring turns orange when the predicted rest point is inside the chalk ring. That teaches the "stuck in the ring" rule before it costs a turn.
- The won pile is a tray of marble-coloured dots under each score chip, fed by the 3D marbles flying to the chip. The score number counts up as each marble arrives, not at settle.
- With `#dbg` on the URL the start card is skipped so test tools drop straight into a game as before; add `?intro` to see it.
- Rules, launch height, ring size, grip numbers and the hand animation are untouched.

Not done
- Sound levels were set by reasoning, not by ear (headless environment). They need one listening pass on a phone.
- Grass through the hands, back-lit dark marbles, a physical won pile, optional aim guide.
