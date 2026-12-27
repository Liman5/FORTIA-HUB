import { build } from "esbuild";
import { mkdir, copyFile, readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { join } from "node:path";
const root=fileURLToPath(new URL("../",import.meta.url));
const output=join(root,"public","offline-library.js");
const compiled=await build({entryPoints:[join(root,"lib/services/offlineLibraryShell.ts")],bundle:true,format:"esm",platform:"browser",target:"es2022",minify:true,legalComments:"inline",write:false});
const check=process.argv.includes("--check");
if(check){
 const current=await readFile(output);
 if(!Buffer.from(compiled.outputFiles[0].contents).equals(current))throw Error("Offline shell bundle must be regenerated.");
}else{
 const {writeFile}=await import("node:fs/promises");await writeFile(output,compiled.outputFiles[0].contents);
}
const reader=join(root,"public","offline-reader");
if(!check)await mkdir(reader,{recursive:true});
for(const [source,destination] of [["build/pdf.min.mjs","pdf.min.mjs"],["build/pdf.worker.min.mjs","pdf.worker.min.mjs"],["LICENSE","LICENSE"]]){
 const from=join(root,"node_modules","pdfjs-dist",source),to=join(reader,destination);
 if(check){if(!Buffer.from(await readFile(from)).equals(await readFile(to)))throw Error("Offline PDF distribution changed: "+destination);}
 else await copyFile(from,to);
}
console.log(check?"Offline library assets verified":"Offline library assets built");
