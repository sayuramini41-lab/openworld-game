// Relay (TURN) server for co-op. Needed when two phones cannot reach each other directly, which is common on
// mobile data: the game data then goes through the relay.
// TURN_API: the "get credentials" address of a TURN provider that returns a list of ICE servers, for Metered:
//   https://YOUR-APP.metered.live/api/v1/turn/credentials?apiKey=YOUR_API_KEY
// This repository is public, so the address (it holds a key) is not written here: put it in the repository secret
// TURN_API (Settings -> Secrets and variables -> Actions) and the APK build adds it.
export const TURN_API = (import.meta.env || {}).VITE_TURN_API || '';
export const TURN = [];      // or fixed entries: { urls: 'turn:relay.example.com:443', username: '...', credential: '...' }
