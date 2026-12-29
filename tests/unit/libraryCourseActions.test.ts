import {test} from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {confirmAndroidPopup} from "../../components/ui/AndroidPopup";

const source=readFileSync("components/learning/LibraryTools.tsx","utf8");
const css=readFileSync("components/learning/CourseActions.module.css","utf8");
const menu=source.slice(source.indexOf("export function CourseActions("));
const helper=readFileSync("components/ui/AndroidPopup.ts","utf8");

test("course actions render a top-layer pop-up instead of expanding the card",()=>{
  assert.match(menu,/aria-haspopup="dialog"/);
  assert.match(menu,/panel\.showModal\(\)/);
  assert.match(menu,/<dialog ref=\{dialog\}/);
  assert.doesNotMatch(menu,/<details/);
  assert.match(css,/\.popup\{[^}]*position:fixed/);
  assert.match(css,/width:min\(18rem,calc\(100vw - 24px\)\)/);
});

test("menu preserves the course and offline actions and confirmation gates",()=>{
  for(const label of ["Continuer","Télécharger une leçon","Archiver","Restaurer","Supprimer les copies locales","Supprimer de ma biblioth\u00e8que"]){assert.ok(menu.includes(label),label);}
  assert.match(menu,/href=\{href\+"#offline"\}/);
  const hiddenGate=menu.match(/if\(state==="hidden"&&!await confirmAndroidPopup\(\{[^}]*exactText:title[^}]*\}\)\)return;/);
  assert.ok(hiddenGate,"hiding requires an explicitly accepted exact-title confirmation");
  assert.ok(menu.indexOf(hiddenGate[0])<menu.indexOf('fetch("/api/academy/library"'),"confirmation precedes the write");
  const localGate=menu.match(/if\(!await confirmAndroidPopup\(\{[^}]*message:"Retirer les copies de cet appareil \?"[^}]*\}\)\)return;/);
  assert.ok(localGate,"local removal requires an explicitly accepted confirmation");
  assert.ok(menu.indexOf(localGate[0])<menu.indexOf("await deleteLessonOffline"),"confirmation precedes local deletion");
  assert.match(helper,/ok\.disabled = true/);
  assert.match(helper,/ok\.disabled = input!\.value !== options\.exactText/);
  assert.match(helper,/if \(ok\.disabled \|\| \(input && input\.value !== options\.exactText\)\) return;\s*finish\(true\)/);
  assert.match(helper,/cancel\.addEventListener\("click", \(\) => finish\(false\)\)/);
  assert.match(helper,/dialog\.addEventListener\("cancel", event => \{ event\.preventDefault\(\); finish\(false\); \}\)/);
  assert.match(menu,/fetch\("\/api\/academy\/library"/);
  assert.match(menu,/onCancel=\{event=>\{event\.preventDefault\(\);close\(\);/);
});

test("web fallback requires confirmation AND the exact case-sensitive title; cancellation never authorizes",async()=>{
  const original=Object.getOwnPropertyDescriptor(globalThis,"window");
  let accepted=false, typed:string|null=null, confirmCalls=0, promptCalls=0;
  Object.defineProperty(globalThis,"window",{configurable:true,value:{
    confirm:()=>{confirmCalls++;return accepted;},
    prompt:()=>{promptCalls++;return typed;}
  }});
  const options={title:"Delete",message:"Delete this course?",tone:"danger" as const,exactText:"Cours test"};
  try{
    assert.equal(await confirmAndroidPopup(options),false);
    assert.equal(promptCalls,0,"declining the first confirmation must not prompt");
    accepted=true;
    for(const wrong of [null,"cours test","Cours test ","unrelated"]){
      typed=wrong;
      assert.equal(await confirmAndroidPopup(options),false);
    }
    typed="Cours test";
    assert.equal(await confirmAndroidPopup(options),true);
    assert.equal(confirmCalls,6);
    assert.equal(promptCalls,5);
    const local={title:"Delete",message:"Delete this local copy?",tone:"danger" as const};
    accepted=false;
    assert.equal(await confirmAndroidPopup(local),false);
    accepted=true;
    assert.equal(await confirmAndroidPopup(local),true);
    assert.equal(promptCalls,5,"local confirmation requires no title prompt");
  }finally{
    if(original)Object.defineProperty(globalThis,"window",original);
    else Reflect.deleteProperty(globalThis,"window");
  }
});
