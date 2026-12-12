// ======================================================
// KULZZY RADIO NETWORK — LIVE COMMUNITY ADMIN
// Global booking pause/resume and public booking notice.
// Existing Firebase caller paths and WebRTC controls retained.
// ======================================================

import { auth, db } from "./firebase.js";

import {
  signInWithEmailAndPassword,
  onAuthStateChanged,
  signOut
} from "https://www.gstatic.com/firebasejs/12.1.0/firebase-auth.js";

import {
  ref,
  onValue,
  update,
  set
} from "https://www.gstatic.com/firebasejs/12.1.0/firebase-database.js";

function startAdmin(){

const $=id=>document.getElementById(id);

const loginBox=$("loginBox");
const adminPanel=$("adminPanel");
const adminEmail=$("adminEmail");
const adminPassword=$("adminPassword");
const loginButton=$("loginButton");
const logoutButton=$("logoutButton");
const adminMessage=$("adminMessage");
const controlMessage=$("controlMessage");

const generalMuteButton=$("generalMuteButton");
const allowOneButton=$("allowOneButton");

const callersList=$("callersList");
const callerCount=$("callerCount");

const bookingStatus=$("bookingStatus");
const pauseBookingsButton=$("pauseBookingsButton");
const resumeBookingsButton=$("resumeBookingsButton");

// PUBLIC BOOKING NOTICE ELEMENTS
const bookingNoticeInput=$("bookingNoticeInput");
const publishBookingNoticeButton=$("publishBookingNoticeButton");
const removeBookingNoticeButton=$("removeBookingNoticeButton");
const bookingNoticeAdminStatus=$("bookingNoticeAdminStatus");

if(!loginBox||!adminPanel||!loginButton||!callersList||!callerCount){
console.error("Admin page is missing required elements.");
return;
}

const BOOKING_PAUSE_PATH="settings/liveCallBookingsPaused";
const BOOKING_NOTICE_PATH="settings/liveCallBookingsNotice";

const DEFAULT_BOOKING_NOTICE=
"TOO MANY CELEBRANTS, STAY ON THE QUEUE. WE WILL OPEN SOON.";

let callers={};
let generalMute=true;
let allowOneMode=false;
let selectedCaller=null;
let connectedCaller=null;

let callersUnsubscribe=null;
let bookingUnsubscribe=null;
let bookingNoticeUnsubscribe=null;

let webRTCModulePromise=null;
let loginInProgress=false;
let bookingPaused=false;
let bookingStatusLoaded=false;
let bookingActionInProgress=false;
let noticeActionInProgress=false;
let currentBookingNotice="";

const showLoginMessage=message=>{
if(adminMessage)adminMessage.textContent=message||"";
};

const showControlMessage=message=>{
if(controlMessage)controlMessage.textContent=message||"";
};

function showNoticeStatus(message,type=""){

if(!bookingNoticeAdminStatus)return;

bookingNoticeAdminStatus.textContent=message||"";

bookingNoticeAdminStatus.classList.remove("success","error");

if(type){
bookingNoticeAdminStatus.classList.add(type);
}

}

function getWebRTC(){

if(!webRTCModulePromise){

webRTCModulePromise=import("./webrtc.js").catch(error=>{

webRTCModulePromise=null;

console.error("WebRTC module could not be loaded:",error);

throw new Error(
"The caller microphone engine could not be loaded. Check js/webrtc.js."
);

});

}

return webRTCModulePromise;

}

async function connectCallerMicrophone(uid){

const webRTC=await getWebRTC();

return webRTC.connectHost(uid);

}

async function closeCallerMicrophone(uid){

if(!uid)return;

const webRTC=await getWebRTC();

return webRTC.closeWebRTC(uid);

}

function escapeHTML(value){

return String(value??"")
.replace(/&/g,"&amp;")
.replace(/</g,"&lt;")
.replace(/>/g,"&gt;")
.replace(/"/g,"&quot;")
.replace(/'/g,"&#039;");

}

function updateControlUI(){

if(generalMuteButton){
generalMuteButton.classList.toggle("active",generalMute);
}

if(allowOneButton){
allowOneButton.classList.toggle("active",allowOneMode);
}

}


// ======================================================
// GLOBAL BOOKING STATUS
// EXISTING PAUSE/RESUME CONTROL — KEPT INDEPENDENT
// ======================================================

function renderBookingStatus(){

if(!bookingStatus)return;

bookingStatus.classList.remove("open","paused","checking");

if(!bookingStatusLoaded){

bookingStatus.classList.add("checking");

bookingStatus.innerHTML=
"<strong>CHECKING BOOKING STATUS...</strong>Waiting for Firebase.";

}else if(bookingPaused){

bookingStatus.classList.add("paused");

bookingStatus.innerHTML=
"<strong>⏸ BOOKINGS ARE PAUSED</strong>New customers cannot start a live-call booking.";

}else{

bookingStatus.classList.add("open");

bookingStatus.innerHTML=
"<strong>▶ BOOKINGS ARE OPEN</strong>Customers can submit new live-call requests.";

}

if(pauseBookingsButton){

pauseBookingsButton.disabled=
bookingActionInProgress||!bookingStatusLoaded||bookingPaused;

}

if(resumeBookingsButton){

resumeBookingsButton.disabled=
bookingActionInProgress||!bookingStatusLoaded||!bookingPaused;

}

}


function startBookingStatusListener(){

if(bookingUnsubscribe)return;

bookingStatusLoaded=false;

renderBookingStatus();

bookingUnsubscribe=onValue(

ref(db,BOOKING_PAUSE_PATH),

snapshot=>{

bookingPaused=snapshot.val()===true;

bookingStatusLoaded=true;

renderBookingStatus();

},

error=>{

console.error("Booking status listener error:",error);

bookingStatusLoaded=false;

renderBookingStatus();

showControlMessage(
"❌ Cannot read booking status: "+
(error.message||"Firebase database error.")
);

}

);

}


async function setBookingsPaused(paused){

if(bookingActionInProgress)return;

bookingActionInProgress=true;

renderBookingStatus();

try{

await set(ref(db,BOOKING_PAUSE_PATH),paused);

bookingPaused=paused;

bookingStatusLoaded=true;

renderBookingStatus();

showControlMessage(

paused
?"⏸ New live-call bookings have been paused globally."
:"▶ Live-call bookings have been reopened globally."

);

}catch(error){

console.error("Booking control error:",error);

showControlMessage(
"❌ Could not change booking status: "+
(error.message||"Firebase update failed.")
);

}finally{

bookingActionInProgress=false;

renderBookingStatus();

}

}


if(pauseBookingsButton){

pauseBookingsButton.addEventListener("click",()=>{

setBookingsPaused(true);

});

}


if(resumeBookingsButton){

resumeBookingsButton.addEventListener("click",()=>{

setBookingsPaused(false);

});

}


// ======================================================
// PUBLIC BOOKING NOTICE
// FIXED ANNOUNCEMENT — NO CUSTOM TYPING REQUIRED
// DOES NOT CHANGE GLOBAL PAUSE/RESUME STATUS
// ======================================================

function prepareFixedNotice(){

if(bookingNoticeInput){

bookingNoticeInput.value=DEFAULT_BOOKING_NOTICE;
bookingNoticeInput.readOnly=true;
bookingNoticeInput.setAttribute("readonly","readonly");

}

}


function startBookingNoticeListener(){

if(bookingNoticeUnsubscribe)return;

prepareFixedNotice();

bookingNoticeUnsubscribe=onValue(

ref(db,BOOKING_NOTICE_PATH),

snapshot=>{

const value=snapshot.val();

if(value===true){

currentBookingNotice=DEFAULT_BOOKING_NOTICE;

}else if(typeof value==="string"&&value.trim()){

currentBookingNotice=DEFAULT_BOOKING_NOTICE;

}else if(value&&typeof value==="object"&&value.active===true){

currentBookingNotice=DEFAULT_BOOKING_NOTICE;

}else{

currentBookingNotice="";

}

prepareFixedNotice();

if(currentBookingNotice){

showNoticeStatus(
"📢 PUBLIC NOTICE IS CURRENTLY PUBLISHED. New booking form is covered.",
"success"
);

if(publishBookingNoticeButton){
publishBookingNoticeButton.disabled=true;
}

if(removeBookingNoticeButton){
removeBookingNoticeButton.disabled=false;
}

}else{

showNoticeStatus(
"Public notice is not published. The notice cover is inactive."
);

if(publishBookingNoticeButton){
publishBookingNoticeButton.disabled=false;
}

if(removeBookingNoticeButton){
removeBookingNoticeButton.disabled=true;
}

}

},

error=>{

console.error("Booking notice listener error:",error);

showNoticeStatus(
"❌ Cannot load the public notice: "+
(error.message||"Firebase database error."),
"error"
);

}

);

}


async function publishBookingNotice(){

if(noticeActionInProgress)return;

noticeActionInProgress=true;

if(publishBookingNoticeButton){
publishBookingNoticeButton.disabled=true;
}

if(removeBookingNoticeButton){
removeBookingNoticeButton.disabled=true;
}

showNoticeStatus(
"Publishing the fixed public booking notice..."
);

try{

// ONLY the notice path is changed.
// The existing pause/resume setting is untouched.

await set(
ref(db,BOOKING_NOTICE_PATH),
DEFAULT_BOOKING_NOTICE
);

currentBookingNotice=DEFAULT_BOOKING_NOTICE;

prepareFixedNotice();

showNoticeStatus(
"✅ PUBLIC NOTICE PUBLISHED. The booking page will display the notice cover.",
"success"
);

showControlMessage(
"📢 Public booking notice published. Existing pause/resume setting was not changed."
);

}catch(error){

console.error("Publish booking notice error:",error);

showNoticeStatus(
"❌ Could not publish notice: "+
(error.message||"Firebase update failed."),
"error"
);

showControlMessage(
"❌ Notice publishing failed. Check Firebase permissions and connection."
);

}finally{

noticeActionInProgress=false;

if(publishBookingNoticeButton){
publishBookingNoticeButton.disabled=!!currentBookingNotice;
}

if(removeBookingNoticeButton){
removeBookingNoticeButton.disabled=!currentBookingNotice;
}

}

}


async function removeBookingNotice(){

if(noticeActionInProgress)return;

if(!window.confirm(
"Remove the public booking notice and reveal the booking form?"
))return;

noticeActionInProgress=true;

if(publishBookingNoticeButton){
publishBookingNoticeButton.disabled=true;
}

if(removeBookingNoticeButton){
removeBookingNoticeButton.disabled=true;
}

showNoticeStatus(
"Removing the public booking notice..."
);

try{

// ONLY the notice is removed.
// Global booking pause/resume remains unchanged.

await set(
ref(db,BOOKING_NOTICE_PATH),
null
);

currentBookingNotice="";

prepareFixedNotice();

showNoticeStatus(
"✅ PUBLIC NOTICE REMOVED. The notice cover is inactive.",
"success"
);

showControlMessage(
"▶ Public booking notice removed. Existing pause/resume setting was not changed."
);

}catch(error){

console.error("Remove booking notice error:",error);

showNoticeStatus(
"❌ Could not remove notice: "+
(error.message||"Firebase update failed."),
"error"
);

showControlMessage(
"❌ Could not remove notice. Check Firebase permissions and connection."
);

}finally{

noticeActionInProgress=false;

if(publishBookingNoticeButton){
publishBookingNoticeButton.disabled=!!currentBookingNotice;
}

if(removeBookingNoticeButton){
removeBookingNoticeButton.disabled=!currentBookingNotice;
}

}

}


if(publishBookingNoticeButton){

publishBookingNoticeButton.addEventListener(
"click",
publishBookingNotice
);

}


if(removeBookingNoticeButton){

removeBookingNoticeButton.addEventListener(
"click",
removeBookingNotice
);

}


// ======================================================
// CALLER DISPLAY
// ======================================================

function renderCallers(){

const ids=Object.keys(callers);

callerCount.textContent=String(ids.length);

if(!ids.length){

callersList.innerHTML=
'<div class="empty-callers">📭 No callers connected.</div>';

return;

}

callersList.innerHTML="";

ids.forEach(uid=>{

const caller=callers[uid];

if(!caller)return;

const isMuted=caller.muted===true;

const isOnline=
caller.online!==false&&caller.status!=="disconnected";

const isAllowed=
caller.allowedToSpeak===true&&caller.muted===false;

let statusText="⏳ WAITING";

if(!isOnline)statusText="⚫ OFFLINE";
else if(isAllowed)statusText="🎙️ SPEAKING";
else if(isMuted)statusText="🔇 MUTED";

const card=document.createElement("div");

card.className="caller-card";

card.innerHTML=`

<div class="caller-information">

<div class="caller-icon">👤</div>

<div>

<div class="caller-phone">
${escapeHTML(caller.phone||"Unknown caller")}
</div>

<div class="caller-status">${statusText}</div>

</div>

</div>

<div class="caller-controls">

<button
class="allow-button"
data-action="allow"
data-uid="${escapeHTML(uid)}">
🎙️ ALLOW
</button>

<button
class="mute-button"
data-action="mute"
data-uid="${escapeHTML(uid)}">

${isMuted?"🔊 UNMUTE":"🔇 MUTE"}

</button>

<button
class="disconnect-button"
data-action="disconnect"
data-uid="${escapeHTML(uid)}">
❌ DISCONNECT
</button>

</div>`;

callersList.appendChild(card);

});

}


function stopCallerListener(){

if(typeof callersUnsubscribe==="function"){

try{

callersUnsubscribe();

}catch(error){

console.warn(error);

}

}

callersUnsubscribe=null;

}


function stopBookingStatusListener(){

if(typeof bookingUnsubscribe==="function"){

try{

bookingUnsubscribe();

}catch(error){

console.warn(error);

}

}

bookingUnsubscribe=null;

bookingStatusLoaded=false;

renderBookingStatus();

}


function stopBookingNoticeListener(){

if(typeof bookingNoticeUnsubscribe==="function"){

try{

bookingNoticeUnsubscribe();

}catch(error){

console.warn(error);

}

}

bookingNoticeUnsubscribe=null;

}


function startCallerListener(){

if(callersUnsubscribe||!auth.currentUser)return;

showControlMessage(
"📡 Connecting to the live callers list..."
);

callersUnsubscribe=onValue(

ref(db,"callers"),

snapshot=>{

const data=snapshot.val()||{};

Object.keys(data).forEach(uid=>{

if(data[uid]){

callers[uid]={

...(callers[uid]||{}),

...data[uid]

};

}

});

renderCallers();

showControlMessage(
"✅ Live callers list is connected."
);

},

error=>{

console.error(
"Firebase callers listener error:",
error
);

stopCallerListener();

showControlMessage(
"❌ Firebase cannot read callers: "+
(error.message||error.code||"Database error")
);

callersList.innerHTML=
'<div class="empty-callers">❌ Unable to load callers. Check Firebase Database rules and connection.</div>';

}

);

}


// ======================================================
// MICROPHONE CONTROLS
// ======================================================

async function activateGeneralMute(){

try{

generalMute=true;

allowOneMode=false;

const updates={};

Object.keys(callers).forEach(uid=>{

updates[`callers/${uid}/muted`]=true;

updates[`callers/${uid}/allowedToSpeak`]=false;

updates[`callers/${uid}/status`]="muted";

});

if(Object.keys(updates).length){

await update(ref(db),updates);

}

if(connectedCaller){

const oldUid=connectedCaller;

connectedCaller=null;

selectedCaller=null;

try{

await closeCallerMicrophone(oldUid);

}catch(error){

console.error(error);

}

}

Object.keys(callers).forEach(uid=>{

callers[uid]={

...callers[uid],

muted:true,

allowedToSpeak:false,

status:"muted"

};

});

updateControlUI();

renderCallers();

showControlMessage(
"🔇 General Mute is active. All callers are muted."
);

}catch(error){

console.error(error);

showControlMessage(
"❌ Unable to activate General Mute: "+
(error.message||"")
);

}

}


async function allowCaller(uid){

const caller=callers[uid];

if(!caller){

showControlMessage(
"❌ Caller is no longer available."
);

return;

}

if(caller.online===false||caller.status==="disconnected"){

showControlMessage(
"📱 This caller is offline."
);

return;

}

try{

const updates={};

if(allowOneMode){

Object.keys(callers).forEach(otherUid=>{

if(otherUid===uid)return;

updates[`callers/${otherUid}/muted`]=true;

updates[`callers/${otherUid}/allowedToSpeak`]=false;

updates[`callers/${otherUid}/status`]="muted";

});

}

updates[`callers/${uid}/muted`]=false;

updates[`callers/${uid}/allowedToSpeak`]=true;

updates[`callers/${uid}/status`]="speaking";

updates[`callers/${uid}/online`]=true;

await update(ref(db),updates);

if(connectedCaller&&connectedCaller!==uid){

const oldUid=connectedCaller;

connectedCaller=null;

selectedCaller=null;

try{

await closeCallerMicrophone(oldUid);

}catch(error){

console.error(error);

}

}

showControlMessage(
"🎙️ Caller allowed. Connecting microphone..."
);

await connectCallerMicrophone(uid);

connectedCaller=uid;

selectedCaller=uid;

Object.keys(updates).forEach(path=>{

const parts=path.split("/");

if(parts[0]==="callers"&&callers[parts[1]]){

callers[parts[1]][parts[2]]=updates[path];

}

});

renderCallers();

showControlMessage(
"🎙️ Caller is allowed. Waiting for them to press PLAY LIVE AUDIO."
);

}catch(error){

console.error(error);

showControlMessage(
"❌ Unable to connect this caller: "+
(error.message||"")
);

}

}


async function toggleMute(uid){

const caller=callers[uid];

if(!caller){

showControlMessage(
"❌ Caller is no longer available."
);

return;

}

const currentlyMuted=caller.muted===true;

try{

if(currentlyMuted){

if(allowOneMode&&selectedCaller&&selectedCaller!==uid){

showControlMessage(
"GENERAL MUTE + ALLOW 1 PERSON allows only one caller."
);

return;

}

await update(ref(db,`callers/${uid}`),{

muted:false,

allowedToSpeak:true,

status:"speaking",

online:true

});

if(connectedCaller!==uid){

if(connectedCaller){

const oldUid=connectedCaller;

connectedCaller=null;

try{

await closeCallerMicrophone(oldUid);

}catch(error){

console.error(error);

}

}

showControlMessage(
"🎙️ Connecting caller..."
);

await connectCallerMicrophone(uid);

connectedCaller=uid;

selectedCaller=uid;

}

caller.muted=false;

caller.allowedToSpeak=true;

caller.status="speaking";

showControlMessage(
"🔊 Caller microphone is unmuted."
);

}else{

await update(ref(db,`callers/${uid}`),{

muted:true,

allowedToSpeak:false,

status:"muted"

});

if(connectedCaller===uid){

connectedCaller=null;

selectedCaller=null;

try{

await closeCallerMicrophone(uid);

}catch(error){

console.error(error);

}

}

caller.muted=true;

caller.allowedToSpeak=false;

caller.status="muted";

showControlMessage(
"🔇 Caller microphone muted."
);

}

renderCallers();

}catch(error){

console.error(error);

showControlMessage(
"❌ Unable to change caller microphone: "+
(error.message||"")
);

}

}


async function disconnectCaller(uid){

try{

await update(ref(db,`callers/${uid}`),{

online:false,

status:"disconnected",

muted:true,

allowedToSpeak:false

});

if(connectedCaller===uid){

connectedCaller=null;

selectedCaller=null;

try{

await closeCallerMicrophone(uid);

}catch(error){

console.error(error);

}

}

if(callers[uid]){

callers[uid]={

...callers[uid],

online:false,

status:"disconnected",

muted:true,

allowedToSpeak:false

};

}

renderCallers();

showControlMessage(
"❌ Caller disconnected. Their number remains in the caller list."
);

}catch(error){

console.error(error);

showControlMessage(
"❌ Unable to disconnect caller: "+
(error.message||"")
);

}

}


// ======================================================
// LOGIN
// ======================================================

loginButton.addEventListener("click",async()=>{

if(loginInProgress)return;

showLoginMessage("");

const email=adminEmail.value.trim();

const password=adminPassword.value;

if(!email){

showLoginMessage(
"Please enter your admin email."
);

adminEmail.focus();

return;

}

if(!password){

showLoginMessage(
"Please enter your password."
);

adminPassword.focus();

return;

}

loginInProgress=true;

loginButton.disabled=true;

loginButton.textContent="LOGGING IN...";

try{

await signInWithEmailAndPassword(
auth,
email,
password
);

showLoginMessage("");

}catch(error){

console.error(error);

const messages={

"auth/invalid-credential":
"Incorrect email or password.",

"auth/invalid-email":
"Please enter a valid email address.",

"auth/user-not-found":
"Admin account was not found.",

"auth/wrong-password":
"Incorrect password.",

"auth/too-many-requests":
"Too many login attempts. Please try again later.",

"auth/user-disabled":
"This admin account has been disabled.",

"auth/network-request-failed":
"Network error. Check your internet connection.",

"auth/operation-not-allowed":
"Email/password login is not enabled."

};

showLoginMessage(
messages[error.code]||
error.message||
"Unable to login."
);

loginInProgress=false;

loginButton.disabled=false;

loginButton.textContent="LOGIN";

}

});


adminPassword.addEventListener("keydown",event=>{

if(event.key==="Enter"){

event.preventDefault();

loginButton.click();

}

});


if(generalMuteButton){

generalMuteButton.addEventListener(
"click",
activateGeneralMute
);

}


if(allowOneButton){

allowOneButton.addEventListener("click",()=>{

allowOneMode=true;

generalMute=true;

updateControlUI();

showControlMessage(
"🎙️ GENERAL MUTE + ALLOW 1 PERSON is active. Choose ALLOW beside one caller."
);

});

}


callersList.addEventListener("click",async event=>{

const button=event.target.closest("button[data-action]");

if(!button)return;

const uid=button.dataset.uid;

if(!uid)return;

button.disabled=true;

try{

if(button.dataset.action==="allow"){

await allowCaller(uid);

}else if(button.dataset.action==="mute"){

await toggleMute(uid);

}else if(button.dataset.action==="disconnect"){

await disconnectCaller(uid);

}

}finally{

button.disabled=false;

}

});


// ======================================================
// LOGOUT
// ======================================================

if(logoutButton){

logoutButton.addEventListener("click",async()=>{

logoutButton.disabled=true;

try{

if(connectedCaller){

const oldUid=connectedCaller;

connectedCaller=null;

selectedCaller=null;

try{

await closeCallerMicrophone(oldUid);

}catch(error){

console.error(error);

}

}

stopCallerListener();

stopBookingStatusListener();

stopBookingNoticeListener();

await signOut(auth);

}catch(error){

console.error(error);

showControlMessage(
"❌ Unable to logout: "+
(error.message||"")
);

}finally{

logoutButton.disabled=false;

}

});

}


// ======================================================
// AUTH STATE
// ======================================================

onAuthStateChanged(

auth,

user=>{

loginInProgress=false;

loginButton.disabled=false;

loginButton.textContent="LOGIN";

if(user){

loginBox.style.display="none";

adminPanel.style.display="block";

showLoginMessage("");

startCallerListener();

startBookingStatusListener();

startBookingNoticeListener();

updateControlUI();

console.log(
"Admin authenticated:",
user.email||user.uid
);

}else{

stopCallerListener();

stopBookingStatusListener();

stopBookingNoticeListener();

loginBox.style.display="block";

adminPanel.style.display="none";

console.log("No admin user logged in.");

}

},

error=>{

console.error(error);

loginInProgress=false;

loginButton.disabled=false;

loginButton.textContent="LOGIN";

showLoginMessage(
"Firebase authentication could not start: "+
(error.message||error.code||"Please refresh and try again.")
);

}

);


updateControlUI();

renderBookingStatus();

console.log(
"Kulzzy Radio Admin initialized."
);

}


if(document.readyState==="loading"){

document.addEventListener(
"DOMContentLoaded",
startAdmin,
{once:true}
);

}else{

startAdmin();

}
