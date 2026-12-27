import assert from "node:assert/strict";
import { test } from "node:test";
import { readFileSync } from "node:fs";
const source=(file:string)=>readFileSync(file,"utf8");
test("shared logout confirmation uses the native modal and distinct cancel / confirm callbacks",()=>{
 const dialog=source("components/layout/LogoutConfirmDialog.tsx");
 for(const marker of ["element.showModal()",'aria-labelledby="logout-title"',"event.preventDefault();onCancel();","cancelButton.current?.focus()","previouslyFocused?.isConnected","onClick={onConfirm}"]) assert(dialog.includes(marker),marker);
 const shell=source("components/layout/AppShell.tsx");
 assert(shell.includes("onConfirm={() => { setShowLogoutConfirm(false); logoutUser(); }}"));
 assert(shell.includes("window.addEventListener(logoutConfirmationEvent,open)"));
 assert(source("components/pages/MemberPage.tsx").includes("onLogout={requestLogoutConfirmation}"));
});
test("login and registration share official square logo and accessible brand wordmark",()=>{
 assert(source("app/login/page.tsx").includes("<AuthScreen"));
 assert(source("app/register/page.tsx").includes("<AuthScreen"));
 const brand=source("app/login/AuthScreen.tsx");
 assert(brand.includes('src="/pwa-192x192.png"'));
 assert(brand.includes("width={72} height={72}"));
 assert(brand.includes("FORTIA <b>HUB</b>"));
 assert(readFileSync("public/pwa-192x192.png").length>0);
});
