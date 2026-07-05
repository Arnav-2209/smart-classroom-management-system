import { initializeApp } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-app.js";
import {
  getDatabase,
  ref,
  set,
  push,
  onValue,
  remove,
  update
} from "https://www.gstatic.com/firebasejs/10.12.2/firebase-database.js";

const firebaseConfig = {
  apiKey: "YOUR_FIREBASE_API_KEY",
  authDomain: "YOUR_PROJECT.firebaseapp.com",
  databaseURL: "https://YOUR_PROJECT-default-rtdb.firebaseio.com",
  projectId: "YOUR_PROJECT_ID",
  storageBucket: "YOUR_PROJECT.appspot.com",
  messagingSenderId: "YOUR_MESSAGING_SENDER_ID",
  appId: "YOUR_APP_ID"
};

window.THINGSPEAK_CONFIG = {
  channelId: "",
  readApiKey: ""
};

if (!firebaseConfig.apiKey.startsWith("YOUR_")) {
  const app = initializeApp(firebaseConfig);
  const db = getDatabase(app);
  window.firebaseDB = { db, ref, set, push, onValue, remove, update };
} else {
  console.info("[SmartClass] Running in demo mode. Add Firebase and ThingSpeak config for live data.");
}
