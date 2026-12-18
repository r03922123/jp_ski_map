ObjC.import('Foundation');
function run(argv){
  var chars=[]; for (var c=0x4E00;c<=0x9FFF;c++) chars.push(String.fromCharCode(c));
  var src=$(chars.join('\n')); 
  var out=src.stringByApplyingTransformReverse('Hant-Hans', false).js;
  var o=out.split('\n'); var m={}; for (var i=0;i<chars.length;i++){ if (o[i]!==chars[i]) m[chars[i]]=o[i]; }
  return JSON.stringify({n:Object.keys(m).length, sameLen: o.length===chars.length, map:m});
}
