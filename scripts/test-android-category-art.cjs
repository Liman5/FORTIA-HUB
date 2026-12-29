const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const { chromium } = require(process.env.FORTIA_PLAYWRIGHT_CORE || 'playwright-core');
const root = path.resolve(__dirname, '..');
const cssFile = 'components/pages/FortiaHome.module.css';
const current = fs.readFileSync(path.join(root, cssFile),'utf8');
const previous = process.env.FORTIA_CATEGORY_BASELINE
  ? execFileSync('git',['show',process.env.FORTIA_CATEGORY_BASELINE+':'+cssFile],{cwd:root,encoding:'utf8'})
  : null;
const assets = ['book','business','palette','calculator','chip','megaphone'];
const names = ['eBook PDF','Business & Entrepreneuriat','Design & Création','Finance & Gestion','IA & Technologie','Marketing Digital'];
function imgBody(name) {
  const content = fs.readFileSync(path.join(root,'public/fortia-mobile-art',name+'.webp')).toString('base64');
  return '<img src="data:image/webp;base64,'+content+'" alt="" width="120" height="120" style="object-fit:contain">';
}
const fallbackSvg = '<svg viewBox="0 0 120 100" aria-hidden="true"><rect x="25" y="20" width="70" height="60" rx="9" fill="#796ac4"/></svg>';
const customImg = '<img alt="" width="100" height="150" src="data:image/svg+xml,%3Csvg xmlns=%22http://www.w3.org/2000/svg%22 width=%22100%22 height=%22150%22%3E%3Crect width=%22100%22 height=%22150%22 fill=%22%23659eaf%22/%3E%3C/svg%3E">';
function rail(native, extraClass) {
  const entries = assets.map((name,i)=>'<a href="#" class="categoryTile"><span class="categoryArt">'+(native?imgBody(name):fallbackSvg)+'</span><span>'+names[i]+'</span><small>5 ressources</small></a>');
  entries.push('<a href="#" class="categoryTile"><span class="categoryArt">'+fallbackSvg+'</span><span>Organisation</span><small>2 formations</small></a>');
  entries.push('<a href="#" class="categoryTile"><span class="categoryArt">'+customImg+'</span><span>Image personnalisée</span><small>1 formation</small></a>');
  return '<div class="railWrap"><div class="rail '+extraClass+'">'+entries.join('')+'</div></div>';
}
(async()=>{
  const browser=await chromium.launch({channel:'chrome',headless:true,args:['--no-sandbox']});
  let count=0, reproduced=0;
  try {
    for(const width of [320,390,430]) for(const dark of [false,true]) for(const native of [false,true]){
      const page=await browser.newPage({viewport:{width,height:790},isMobile:true,hasTouch:true,userAgent:native?'Mozilla/5.0 Android FortiaAndroid/1':'Mozilla/5.0 Android'});
      const errors=[];page.on('pageerror', e=>errors.push(String(e)));
      async function layout(css){
        // Use the real CSS module rules with their class names in a faithful isolated fixture:
        // the application compiler removes the :global wrapper and hashes local class names.
        const rules=css.replace(/:global\(([^)]+)\)/g,'$1');
        await page.setContent('<!doctype html><html class="'+(dark?'dark':'light')+'" '+(native?'data-android="true"':'')+'><head><meta name="viewport" content="width=device-width, initial-scale=1"><style>*{box-sizing:border-box}body{margin:0;font-family:Arial,sans-serif}a{text-decoration:none;color:inherit}img,svg{display:block;vertical-align:middle}html{--fa-soft:#e7edf4}html.dark{--fa-soft:#263347}'+rules+'</style></head><body><main class="page"><div class="flow"><section><h2>Explorer par catégorie</h2>'+rail(native,'categoryRail')+'</section><section><h2>Ressources numériques</h2>'+rail(native,'')+'</section></div></main></body></html>');
        await page.evaluate(()=>Promise.all(Array.from(document.images).map(i=>i.decode())));
        return page.evaluate(()=>Array.from(document.querySelectorAll('.rail')).map(rail=>{
          const rr=rail.getBoundingClientRect();
          return {width:rr.width,scrolls:rail.scrollWidth>rail.clientWidth, cards:Array.from(rail.children).map(card=>{
            const a=card.querySelector('.categoryArt'),child=a.firstElementChild;
            const p=a.getBoundingClientRect(),r=child.getBoundingClientRect(),b=card.getBoundingClientRect();
            return {cardWidth:b.width,cardLeft:b.left-rr.left,cardRight:b.right-rr.right,boxWidth:p.width,boxHeight:p.height,w:r.width,h:r.height,top:r.top-p.top,left:r.left-p.left,bottom:p.bottom-r.bottom,right:p.right-r.right,fit:getComputedStyle(child).objectFit,display:getComputedStyle(a).display,decoded:child.tagName.toLowerCase()!=='img'||child.naturalWidth>0};
          })};
        }));
      }
      const before=previous?await layout(previous):null;
      const after=await layout(current);
      for(const result of after) assert.ok(result.scrolls,'horizontal scrolling remains available');
      if(native){
        after.forEach(result=>{
          result.cards.forEach((c,i)=>{
            assert.ok(c.decoded,'asset decoded');
            assert.ok(c.top>=3&&c.bottom>=3&&c.left>=3&&c.right>=3,'full image with inset: '+JSON.stringify(c));
            assert.ok(c.h<=46.1&&c.w<=48.1,'bounded artwork');
            assert.ok(Math.abs(c.top-c.bottom)<1.1&&Math.abs(c.left-c.right)<1.1,'centered');
            if(i<4) assert.ok(c.cardLeft>=-1&&c.cardRight<=1,'four whole cards visible: '+JSON.stringify(c));
          });
        });
        if(before&&before.some(r=>r.cards.some(c=>c.bottom<0))) reproduced++;
      } else if(before) assert.deepEqual(after,before,'web/PWA layout unchanged');
      assert.equal(errors.length,0);
      console.log('PASS',native?'Android':'Web/PWA',width,dark?'dark':'light');
      count++;await page.close();
    }
    if(previous) console.log('Original vertical clipping reproduced in',reproduced,'native variants');
    console.log(count+'/12 layout scenarios passed');
  } finally {await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});