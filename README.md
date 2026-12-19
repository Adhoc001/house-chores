# 🏠 Apartment-B3L13

A shared house-chores checklist for two people. Check off chores by room, see who did what and when, look back through the history calendar, and see charts on the stats dashboard. Changes sync live between your phones, tablets and laptops through Firebase.

Until `firebase-config.js` is filled in, the site runs in **demo mode**: sample data is saved in that browser only.

## Files

| File | What it does |
|---|---|
| `index.html` | Page layout |
| `style.css` | Look and feel, and the phone/tablet/laptop layouts |
| `app.js` | Checklist, history, stats and chore management |
| `charts.js` | Line, donut and meter charts and tables |
| `backend.js` | Saving: Firebase, or demo mode on this device only |
| `firebase-config.js` | **Your Firebase project settings (you paste these in)** |
| `firestore.rules` | Security rules: only your two Google accounts can get in |

## Setup (about 10 minutes, one time)

### 1. Create the Firebase project
1. Go to <https://console.firebase.google.com> and click **Create a project** (for example "house-chores"). You can turn Google Analytics off.
2. Click the **Web** icon (`</>`) to add a web app. Give it a nickname. You don't need Firebase Hosting.
3. Firebase shows a `firebaseConfig = { ... }` block. Copy its values into **`firebase-config.js`**.

### 2. Turn on Google sign-in
1. Go to **Build → Authentication → Get started → Sign-in method**, choose **Google**, **Enable** it, and **Save**.
2. Go to **Authentication → Settings → Authorized domains**, click **Add domain** and enter `YOUR-GITHUB-USERNAME.github.io`. (`localhost` is already allowed.)

### 3. Create the database and lock it down
1. Go to **Build → Firestore Database → Create database**. Pick a location near you, and start in **production mode**.
2. Open the **Rules** tab and paste in the contents of `firestore.rules`.
3. **Replace the two example emails with your two Google emails**, then click **Publish**.
   (Type your real emails only in the Firebase console. The copy in this repo can keep the placeholders, so your emails never appear on GitHub.)

### 4. Put it on GitHub Pages
1. Create a repository on GitHub and push these files to it.
2. Go to the repo's **Settings → Pages → Build and deployment**, choose **Deploy from a branch**, then **`main`** and **`/ (root)`**, and **Save**.
3. After a minute or so, the site is live at `https://YOUR-GITHUB-USERNAME.github.io/REPO-NAME/`.

### 5. Sign in
- **The first person to sign in** creates the household, with the starter rooms and chores, and becomes person 1 (blue).
- **The second person to sign in** becomes person 2 (pink).
- Anyone else is blocked by the security rules.
- Rename yourselves any time in **Chores → Names** (person 1 only).
- **Person 1 can change everything. Person 2 can view everything (including the money charts on Stats) but can only change Groceries and Others, and can't open the Finance tab.** Anything else shows an "Access restricted" pop-up, and `firestore.rules` blocks it on the server too.

## Testing on your computer before publishing

Google sign-in doesn't work from a file opened by double-clicking it. Run a small local server instead:

```sh
cd house-chores
python3 -m http.server 8000
```

Then open <http://localhost:8000>.

## Good to know
- **Offline:** the checklist still opens and saves with no signal, and syncs when you're back online. The dot next to the title shows **Live**, **Saving…** or **Offline**.
- **Free:** two people stay far inside Firebase's free tier.
- **The values in `firebase-config.js` are safe to publish.** They only identify the project. The security rules are what keep everyone else out.
