# Pocket Arcade

Pocket Arcade is a front-end-only motion-controlled browser game platform. Open it on a laptop or TV, scan the QR code with your phone, and use your phone as a wireless motion controller.

## Hosting Notes

- **Static site**: Pocket Arcade has no backend server and stores no gameplay data on any server. High scores and settings live in browser `localStorage`.
- **HTTPS required for motion sensors**: Modern mobile browsers (especially iOS Safari and Chrome on Android) only expose `DeviceOrientationEvent` sensors on secure `https://` origins (or `localhost` during development).
- **Peer-to-peer after handshake**: Device pairing uses the public PeerJS signaling server (`0.peerjs.com`) only for the initial WebRTC handshake. Once paired, controller inputs and haptics travel directly peer-to-peer over WebRTC DataChannels.
- **Network restrictions & fallbacks**: Strict corporate, school, or hotel Wi-Fi networks sometimes block WebRTC STUN/TURN traffic or UDP ports. If a phone cannot connect within 10 seconds—or if the PeerJS CDN cannot be reached—every game remains fully playable with mouse, keyboard, or touch on a single device.

## Adding a New Game

1. Create a module under `src/games/<id>/index.ts` exporting `{ init(ctx), update(dt, input), render(ctx2d, alpha), destroy(), pause(), resume() }`.
2. Register its descriptor `{ id, title, blurb, inputProfile, load }` in `src/games/registry.ts`.
3. No platform code needs to be modified.

## Development & Verification

- Append `?dev=1` to the URL to unlock the **Pointer Test** diagnostic game in the lobby.
- Append `?autostart=1` to jump directly into the first game.
