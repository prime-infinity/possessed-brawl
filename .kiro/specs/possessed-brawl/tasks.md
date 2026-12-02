# Implementation Plan: Spell Duel

## Project History

This project began as **Possessed Brawl**, a webcam-controlled boxing game. It was later changed into **Spell Duel**, a gesture-controlled wizard game.

The old boxing moves, ragdoll physics, stamina attacks, Matter.js plan, calibration flow, template training, and $1 Unistroke Recognizer plan are no longer part of the project. They have been removed from this task list rather than kept as unfinished work.

## Development Handoff

- **Kiro IDE:** Project setup through Stage 2, ending after original Task 18.
- **Handoff point:** Commit `e1125f6` completed Task 18 and the first playable wizard duel.
- **Kiro Crew:** Visual, audio, gameplay, character, responsive UI, testing, and documentation work after Task 18.

The requirements and design files preserve the earlier approved plan. This file records the current implementation.

## Tasks

### Project Setup — Kiro IDE

- [x] 1. Create the TypeScript and Vite project
  - Add the application, Canvas, webcam video, and landscape layout.
  - Add Vitest, fast-check, ESLint, and Prettier.
  - Track the `.kiro/` specification files.

- [x] 2. Add webcam pose tracking
  - Capture webcam input with MediaPipe Pose.
  - Extract and smooth body landmarks.
  - Ignore landmarks with poor visibility.
  - Mirror the player view.

- [x] 3. Replace calibration with direct pose detection
  - Use the right hand as the wand hand.
  - Use the left hand as the ready and cast hand.
  - Remove the required calibration and hand-selection flow.
  - Close the camera guide after a pose is found.

### Stage 1: Gesture Spell Casting — Kiro IDE

- [x] 4. Capture wand strokes
  - Raise the left hand to arm spell drawing.
  - Record the right wrist trail.
  - Lower the left hand to cast.
  - Show ready-hand glow and wand trail feedback.

- [x] 5. Add the simple directional recognizer
  - Recognize circles as Shield.
  - Recognize horizontal lines as Fireball.
  - Recognize vertical lines as Frost.
  - Recognize diagonal lines as Lightning.
  - Reject trails with too few points.
  - Use aspect ratio and displacement instead of the removed $1 recognizer.

- [x] 6. Add spell practice
  - Teach all four spell gestures.
  - Show a filled motion coach and gesture trail.
  - Show three full steps beside the coach.
  - Require each spell before moving forward.
  - Remember practice completion.

- [x] 7. Add spell feedback
  - Show the recognized spell in a compact toast.
  - Show the spell shape without a confidence score.
  - Keep the game visible and interactive behind the toast.

- [x] 8. Complete the Stage 1 checkpoint
  - Confirm pose tracking, gesture drawing, practice, and casting work together.

### Stage 2: Playable Wizard Duel — Kiro IDE

- [x] 9. Build the game engine
  - Track health, mana, positions, casts, shields, status effects, and timers.
  - Deduct spell mana and regenerate mana while idle.
  - Reject casts without enough mana.
  - Keep health and mana inside valid limits.

- [x] 10. Build the spell system
  - Add spell costs and damage.
  - Add Shield, Fireball, Frost, and Lightning rules.
  - Add spell counters and shield breaking.
  - Resolve travelling attacks on impact.

- [x] 11. Build the AI wizard
  - Select spells on a changing timer.
  - Prefer useful counters.
  - Adjust cast speed from player results.
  - Show short taunts.

- [x] 12. Add rounds and scoring
  - Add the round timer and knockout ending.
  - Pick a winner from remaining health.
  - Track scores, combos, and win bonuses.
  - Add Play Again.

- [x] 13. Add the first game renderer
  - Draw both wizards, spells, health, mana, scores, combos, and timer.
  - Draw Shield, Lightning, Fireball, and Frost effects.
  - Keep debug information behind the debug toggle.

- [x] 14. Connect the complete duel flow
  - Send recognized player spells into the game engine.
  - Send AI choices into the game engine.
  - Send game state into the renderer.
  - Show cast failures and round results.

- [x] 15. Add game-engine tests
  - Cover initialization, mana, damage, casting, status effects, and round state.
  - Add property tests for health, mana, and timer bounds.

- [x] 16. Add spell and AI tests
  - Cover spell costs, damage, counters, and resolution.
  - Cover AI timing, spell choices, difficulty, and taunts.

- [x] 17. Add round and renderer tests
  - Cover timers, winners, scoring, combos, UI bars, wizard states, and effects.

- [x] 18. Complete the first playable wizard duel
  - Connect gesture input, player casting, AI casting, spell resolution, rendering, and round endings.
  - **Kiro IDE work ends here.**

## Kiro Crew Work — After Task 18

### Visual Direction and Practice

- [x] 19. Replace crude figures with authored wizard art
  - Add illustrated player and AI wizard SVGs.
  - Add idle and spell-casting poses.
  - Keep spell effects aligned with each wand.

- [x] 20. Improve the practice experience
  - Replace the practice stick figure with a filled motion coach.
  - Place the three full instructions vertically beside the coach.
  - Fix Start Playing so practice enters a real match.
  - Remove confidence scores from player-facing spell feedback.

- [x] 21. Unify the game interface
  - Apply one Arcane Glass style across menus, practice, gameplay, and results.
  - Match buttons, panels, colors, bars, warnings, and webcam framing.
  - Replace the large spell overlay with a small non-blocking toast.

### Haunted Arenas and Combat Feedback

- [x] 22. Add five haunted arenas
  - Add the grand hall, graveyard, library, crypt, and ballroom.
  - Use the chosen arena in menus and fights.
  - Choose a new arena for another match.
  - Fit the full artwork without cropping.

- [x] 23. Fix spell impact timing
  - Delay Fireball and Frost damage until impact.
  - Keep Lightning and Shield immediate.
  - Apply scores, combos, and knockouts at impact.

- [x] 24. Add one-second hit states
  - Lightning stuns and lightly shakes the screen.
  - Frost freezes the target's color and pose.
  - Fireball surrounds the target with reduced flames.
  - Prevent casting while a hit state is active.

- [x] 25. Fix responsive fight rendering
  - Keep Canvas size matched to the visible game area.
  - Keep names, scores, health, and mana aligned on smaller screens.
  - Test common landscape sizes.

### Audio

- [x] 26. Add file-based music and spell sounds
  - Add spooky setup music.
  - Add separate combat music.
  - Add Fireball, Frost, Shield, and Lightning sounds.
  - Use WAV files generated for the project.
  - Use the supplied Lightning MP3 instead of the generated Lightning sound.
  - Add a persistent sound toggle.

### Playable Wizard Roster

- [x] 27. Add character selection
  - Show the Arcane Roster before each match.
  - Let the player select one wizard.
  - Let the AI select a different wizard.
  - Keep the AI choice visible before fighting begins.

- [x] 28. Add five original powered wizards
  - Scorchard Brim: triple Fireball damage.
  - Sir Shields-a-Lot: shields block three attacks.
  - Nikola Zapla: quadruple Lightning damage.
  - Chilliam Shakespear: triple Frost freeze time.
  - Mana Lisa: double mana regeneration.

- [x] 29. Add character-specific SVG art
  - Add five original idle SVGs.
  - Add five matching spell-casting SVGs.
  - Swap art when a wizard begins casting.
  - Mirror AI art toward the player.

- [x] 30. Fix character and replay flow
  - Show selected character names in the fight HUD.
  - Prevent duplicate result dialogs.
  - Reset the match after Play Again.
  - Reopen character selection before the next match.

### Documentation and Release

- [x] 31. Replace the old brawler README
  - Describe Spell Duel as a game.
  - Document gestures, spells, wizards, and game features.
  - Remove developer setup and implementation details.
  - Link the MIT open-source license.

- [x] 32. Keep the MIT license
  - Keep the complete MIT license at the repository root.

- [x] 33. Update the Kiro specification status
  - Keep requirements and design as historical planning records.
  - Note later implementation changes.
  - Record the Kiro IDE to Kiro Crew handoff after Task 18.
  - Remove abandoned brawler and $1 recognizer tasks.

- [ ] 34. Update third-party credits
  - Remove Matter.js because it is not used.
  - Credit the supplied Lightning audio source.
  - Confirm every bundled audio file's source and license.

- [ ] 35. Complete manual device checks
  - Play full matches on target mobile Chrome and Safari devices.
  - Confirm stable landscape performance.
  - Confirm camera and audio permissions.

- [ ] 36. Complete the final hackathon checkpoint
  - Confirm repository visibility and submission details.
  - Confirm documentation and credits are complete.
  - Confirm the final game is ready for submission.

## Current Status

The game is playable from practice through repeated AI matches. The main code, authored SVG characters, haunted arenas, file-based audio, character powers, responsive HUD, and focused tests are complete. Remaining release work is limited to third-party credits, manual device checks, and final submission checks.
