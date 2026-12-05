// Relay (TURN) server for co-op. Needed when two phones cannot reach each other directly, which is common on
// mobile data: the game data then goes through the relay.
// TURN_API: the "get credentials" address of a TURN provider that returns a list of ICE servers, for Metered:
//   https://YOUR-APP.metered.live/api/v1/turn/credentials?apiKey=YOUR_API_KEY
// TURN: or fixed entries, e.g. { urls: 'turn:relay.example.com:443?transport=tcp', username: '...', credential: '...' }
export const TURN_API = '';
export const TURN = [];
