/* The hub moved to ou-meul-roster/. This replaces the old service worker on phones that opened hub/, then removes itself. */
self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", e => e.waitUntil(self.registration.unregister()));
