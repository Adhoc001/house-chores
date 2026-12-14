/* =========================================================
   Firebase settings
   Firebase console → Project settings (⚙️) → "Your apps" → Web app → SDK setup and configuration → Config
   Paste the values below.

   These values are SAFE to publish on GitHub — they only identify your project.
   Who can read/write is enforced by the Firestore security rules (firestore.rules),
   which only allow your two Google accounts.

   While apiKey still says "PASTE_…", the site runs in demo mode (this device only).
   ========================================================= */
window.FIREBASE_CONFIG = {
  apiKey: "PASTE_YOUR_API_KEY",
  authDomain: "your-project-id.firebaseapp.com",
  projectId: "your-project-id",
  storageBucket: "your-project-id.appspot.com",
  messagingSenderId: "000000000000",
  appId: "1:000000000000:web:0000000000000000",
};
