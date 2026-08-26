# Pomodoro App

A mobile-first HTML/CSS/JavaScript Pomodoro timer inspired by the supplied reference screens.

## Files
- `index.html` — app structure and pages
- `style.css` — responsive visual design
- `app.js` — timer, settings, sound, notifications, wake lock, and tracker logic

## Run
Open `index.html` in a modern browser.

For best support for Notifications and Screen Wake Lock, serve the folder from `localhost` or HTTPS rather than opening the HTML directly as a `file://` URL.

## Features implemented
- Pomodoro / short break / long break modes
- Start / pause / reset timer
- Circular progress/pie-style timer
- 2× Pomodoros-until-long-break progress dots
- Configurable durations
- Configurable Pomodoros until long break
- Daily goal setting
- Vibration on completion
- Auto-start breaks
- Auto-start Pomodoros
- Browser notifications
- Screen Wake Lock when supported
- Custom alarm sound selected from the device for the current app session
- Daily, weekly, and date/month/year history tracker
- LocalStorage persistence for settings and completed sessions
- Mobile responsive layout matching the supplied blue/white visual style

## Browser limitations
A normal browser page cannot guarantee a true notification action button that pauses the timer on every Android browser. The app therefore provides a standard browser notification; a native Android wrapper/PWA service worker can be added later for richer notification actions and background behavior.
