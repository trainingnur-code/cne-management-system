import { STANDARDIZED_CNE_MASTER_SUGGESTIONS, CLINICAL_ABBREVIATIONS, ClinicalAbbreviation, normalizeCneVocabulary, StandardizedCneSuggestion } from './cneMasterTerminology';

export interface TopicSuggestion {
  text: string;
}
export interface SpellingCorrection {
  value: string;
  correction: string;
}
export interface CneTopicInterpretation {
  original: string;
  principalConcepts: string[];
  practicalSkills: string[];
  secondaryContext: string[];
  category: 'clinical' | 'professional' | 'education';
  reviewAdvisory: string | null;
}

/** Candidate terminology only. No abbreviation is deemed institutionally approved. */
export const SMART_TOPIC_DICTIONARY_STATS = {
  abbreviations: CLINICAL_ABBREVIATIONS.length,
  preferredTopics: STANDARDIZED_CNE_MASTER_SUGGESTIONS.length,
  // Retained for compatibility with older diagnostic callers only.
  previousTopics: 0,
  correctedHistoricalTopics: 0,
  commonTerms: 0,
  additionalTopics: 0
};

// Deliberately small high-confidence typo map; never use fuzzy replacement for a drug or diagnosis.
const CLINICAL_SPELLING_CORRECTIONS: Record<string, string> = {
  gastritits: 'gastritis',
  folys: "Foley's", foleys: "Foley's",
  hygine: 'hygiene', handhygine: 'hand hygiene',
  infetion: 'infection', doucumentation: 'documentation',
  managment: 'management', managemt: 'management', managemnet: 'management',
  defebrilator: 'defibrillator', difibrilator: 'defibrillator',
  transfussion: 'transfusion', syndome: 'syndrome', circute: 'circuit',
  rhtym: 'rhythm', preganancy: 'pregnancy',
  administation: 'administration', adminstration: 'administration',
  sensitiblity: 'sensitivity', antiepleptic: 'antiepileptic',
  augmention: 'augmentation', hygenic: 'hygienic',
  heamorrhage: 'hemorrhage', chemotharepy: 'chemotherapy',
  resusitation: 'resuscitation', resusit: 'resuscitate',
  pacreas: 'pancreas', valular: 'valvular',
  umbillical: 'umbilical', detaction: 'detection',
  approch: 'approach', tuberculosos: 'tuberculosis',
  entroscopy: 'enteroscopy', cafre: 'care',
  strecher: 'stretcher',
  intracrebral: 'intracerebral',
  neontal: 'neonatal', hyperbilirubinemai: 'hyperbilirubinemia',
  colestasis: 'cholestasis', pnuemonia: 'pneumonia',
  pneumona: 'pneumonia', cholecystits: 'cholecystitis',
  catheterisaton: 'catheterisation', prones: 'prone'
};

const abbrMap = new Map<string, ClinicalAbbreviation[]>();
for (const abbr of CLINICAL_ABBREVIATIONS) {
  const key = abbr.short.toUpperCase();
  const entries = abbrMap.get(key) || [];
  entries.push(abbr);
  abbrMap.set(key, entries);
}

// Lowercase/common English words should never trigger medical interpretation merely
// because their letters happen to equal an abbreviation. "Ms" is a person's title.
const STRICT_UPPERCASE_ONLY = new Set([
  'ALL', 'MS', 'IT', 'IN', 'AT', 'OR', 'IS', 'AM', 'AS', 'BE', 'DO',
  'GO', 'IF', 'ME', 'MY', 'NO', 'OF', 'ON', 'SO', 'TO', 'UP', 'US', 'HE', 'BY'
]);
const CLASSIFICATION_RE = /\bICD[\s\-–]*(?:10|11)\b/gi;

export function correctCompletedClinicalWord(text: string): SpellingCorrection | null {
  if (!text || !text.endsWith(' ')) return null;
  const match = text.match(/(^|[\s,;:.])([a-zA-Z0-9'’-]+)(\s+)$/);
  if (!match) return null;
  const prefix = text.slice(0, match.index! + match[1].length);
  // 'Causality' is valid in research methodology. Correct it only in the
  // unmistakable phrase 'mass causality', never throughout the dictionary.
  if (match[2].toLowerCase() === 'causality' && /\bmass\s+$/i.test(prefix)) {
    return { value: prefix + 'casualty' + match[3], correction: `${match[2]} → casualty` };
  }
  const word = match[2];
  const target = CLINICAL_SPELLING_CORRECTIONS[word.toLowerCase()];
  if (!target) return null;
  const corrected = /^[A-Z]/.test(word) ? target[0].toUpperCase() + target.slice(1) : target;
  return {
    value: prefix + corrected + match[3],
    correction: `${word} → ${corrected}`
  };
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/** Expand only complete tokens, regardless of typed case. Never expand ICD inside ICD-11. */
export function expandTopicAbbreviation(text: string, short: string, replacement: string): string {
  if (!text || !short || !replacement) return text;
  if (/^ICD-(10|11)$/i.test(short)) {
    const code = short.match(/(10|11)$/)![1];
    return text.replace(new RegExp(`(^|[^A-Za-z0-9])ICD[\\s\\-–]*${code}(?=$|[^A-Za-z0-9])`, 'gi'),
      (_all, prefix: string) => prefix + replacement);
  }
  const escaped = escapeRegExp(short);
  const suffix = short.toUpperCase() === 'ICD' ? '(?![\\s\\-–]*(?:10|11)\\b)' : '';
  const regex = new RegExp(`(^|[^A-Za-z0-9])${escaped}${suffix}(?=$|[^A-Za-z0-9])`, 'gi');
  return text.replace(regex, (_all, prefix: string) => prefix + replacement);
}

/** A standalone classification code takes precedence over the ambiguous ICD acronym. */
export function identifyTopicAbbreviations(text: string): ClinicalAbbreviation[] {
  if (!text) return [];
  const found: ClinicalAbbreviation[] = [];
  const seen = new Set<string>();
  const excludedRanges: Array<{start:number;end:number}> = [];
  for (const match of text.matchAll(CLASSIFICATION_RE)) {
    const code = match[0].match(/(10|11)$/)?.[1];
    const entries = code ? abbrMap.get(`ICD-${code}`) : undefined;
    if (!entries) continue;
    excludedRanges.push({start: match.index!, end: match.index! + match[0].length});
    for (const entry of entries) if (!seen.has(entry.short)) { seen.add(entry.short); found.push(entry); }
  }
  const tokenRe = /[A-Za-z][A-Za-z0-9]*/g;
  for (const match of text.matchAll(tokenRe)) {
    const token = match[0];
    if (token.length < 2) continue;
    if (excludedRanges.some(r => match.index! >= r.start && match.index! < r.end)) continue;
    const upper = token.toUpperCase();
    if (STRICT_UPPERCASE_ONLY.has(upper) && token !== upper) continue;
    // "ALL ASPECTS" is ordinary English, including in uppercase CNE titles.
    if (upper === 'ALL' && /^\s+aspects\b/i.test(text.slice(match.index! + token.length))) continue;
    const entries = abbrMap.get(upper);
    if (!entries) continue;
    for (const entry of entries) {
      if (entry.short.length <= 2 && token !== upper) continue;
      if (!seen.has(entry.short)) { seen.add(entry.short); found.push(entry); }
    }
  }
  return found;
}

function clearlyExpandedInTitle(text:string,entry:ClinicalAbbreviation):boolean {
  // "Guillain–Barré Syndrome (GBS)" is NOT an unresolved "GBS".
  // Require a complete parenthesized abbreviation and a documented full form,
  // or the exact educator-selected preferred term. Other ambiguous mentions
  // still require manual clarification.
  if(!new RegExp(`\\(\\s*${escapeRegExp(entry.short)}\\s*\\)`,'i').test(text))return false;
  const tokenPattern=new RegExp(`(^|[^A-Za-z0-9])${escapeRegExp(entry.short)}(?=$|[^A-Za-z0-9])`,'gi');
  const occurrences=[...text.matchAll(tokenPattern)];
  return occurrences.length>0&&occurrences.every(match=>{
    const at=match.index!+match[1].length;
    const before=text.slice(0,at);
    if(!/\(\s*$/.test(before)||!/^\s*\)/.test(text.slice(at+entry.short.length)))return false;
    const normalizedBefore=normalizeClinicalQuery(before);
    return entry.meanings.some(meaning=>{
      const full=normalizeClinicalQuery(meaning);
      return full.length>=5&&(normalizedBefore===full||normalizedBefore.endsWith(' '+full));
    });
  });
}
export function needsTopicClarification(text: string): ClinicalAbbreviation[] {
  return identifyTopicAbbreviations(text).filter(entry => entry.status==='unsafe' ||
    (entry.status==='ambiguous'&&!clearlyExpandedInTitle(text,entry)));
}

function tidy(text: string): string {
  return text.replace(/^[\s:()–-]+|[\s:()–-]+$/g, '').replace(/\s+/g, ' ').trim();
}

function extractCoreTopic(raw: string): string {
  let topic = tidy(raw.replace(/^(?:topic\s*:|cne\s+open\s+forum\s*[:\-]|procedure\s+series\s*[:\-])/i, ''));
  // Remove description phrases only when followed by a substantive clinical concept.
  topic = topic.replace(/^(?:nursing\s+(?:care|management)|care|management)\s+(?:(?:and\s+management)\s+)?(?:of\s+)?(?:(?:the\s+)?patients?\s+(?:with|on|undergoing)\s+)?/i, '');
  topic = topic.replace(/^patients?\s+(?:with|undergoing)\s+/i, '');
  topic = topic.replace(/\s+patients?\s*$/i, '');
  return tidy(topic) || tidy(raw);
}

function splitConcepts(text: string): string[] {
  const topic = tidy(text);
  if (!topic) return [];
  // Shared qualifiers: "acute and chronic liver failure" is two conditions.
  const shared = topic.match(/^(acute|chronic)\s+and\s+(acute|chronic)\s+(.+)$/i);
  if (shared) return [`${shared[1]} ${shared[3]}`, `${shared[2]} ${shared[3]}`];
  // Split only substantive compounds. Do not split "patient and family education",
  // "pre and post-operative" or entire programme names.
  const parts = topic.split(/\s*(?:\/|\s+and\s+|\s+&\s+)\s*/i).map(tidy);
  if (parts.length === 1) return [topic];
  if (parts.some(part => part.length < 3 || /^(its|their|the|post|pre|family|management|care)$/i.test(part))) return [topic];
  if (/\b(?:pre\s*(?:&|and)\s*post|patient\s*(?:&|and)\s*family)\b/i.test(topic)) return [topic];
  return [...new Set(parts)];
}

/**
 * Transparent, lexical topic/skill extraction. This is NOT a diagnosis engine or
 * determination of whether two medical subjects are clinically connected.
 * Educators retain control of the original saved wording.
 */
export function interpretCneTopic(text: string): CneTopicInterpretation {
  const original = text || '';
  const stripped = tidy(original);
  if (!stripped) return {original,principalConcepts:[],practicalSkills:[],secondaryContext:[],category:'clinical',reviewAdvisory:null};
  const skillLabel = /\bskills?\s*:\s*/i.exec(stripped);
  const main = skillLabel ? tidy(stripped.slice(0,skillLabel.index).replace(/\(\s*$/, '')) : stripped;
  const skillPart = skillLabel ? tidy(stripped.slice(skillLabel.index+skillLabel[0].length).replace(/\)+\s*$/, '')) : '';
  const category: CneTopicInterpretation['category'] = /\b(?:soft skills|conflict to collaboration|patient communication|transfusion safety)\b/i.test(main) && /soft skills|conflict to collaboration/i.test(main)
    ? 'professional'
    : /\b(?:workshop|training|orientation|induction|research methodology|library resources|next\s*gen|ICD[\s-]*11)\b/i.test(main)
      ? 'education' : 'clinical';
  const description = main.replace(/^(?:topic\s*:|cne\s+open\s+forum\s*[:\-]|procedure\s+series\s*[:\-])/i,'');
  const mainConcept = extractCoreTopic(description);
  let primaryConcepts = splitConcepts(mainConcept);
  if (/\bICD[\s-]*11\b/i.test(main)) primaryConcepts = ['ICD-11'];
  else if (/\bICD[\s-]*10\b/i.test(main)) primaryConcepts = ['ICD-10'];
  const practicalSkills = splitConcepts(extractCoreTopic(skillPart)).map(skill => {
    const photo = skill.match(/^neonates?\s+on\s+phototherapy$/i);
    return photo ? 'Phototherapy care for neonates' : skill;
  });
  const secondaryContext: string[] = [];
  if (/\bnursing\s+(?:care|management)\b/i.test(main)) secondaryContext.push('Nursing management');
  if (/\b(?:neonatal|neonates|newborn)\b/i.test(main)) secondaryContext.push('Neonatal');
  if (/\b(?:pediatric|paediatric|children)\b/i.test(main)) secondaryContext.push('Pediatric');
  if (/\b(?:prevention|preventing)\b/i.test(main)) secondaryContext.push('Prevention');
  const reviewAdvisory = /\b(?:chronic kidney disease|\bCKD\b)\b/i.test(main) && /\b(?:TURB|TURBT)\b/i.test(skillPart)
    ? 'Please confirm that the bladder procedure skill is intended for this kidney disease session.'
    : null;
  return {original,principalConcepts:primaryConcepts,practicalSkills,secondaryContext,category,reviewAdvisory};
}

/**
 * Word-by-word, abbreviation-safe local search.
 * A full clinical title is a suggestion; aliases are matching metadata only.
 * General linking words may be omitted from matching, never from saved titles.
 */
const GENERIC_QUERY_WORDS = new Set([
  'patient','patients','of','the','a','an','and','with','for','on','in','to','is',
  'its','about','regarding','topic','cne','care','case','nursing','management',
  'plan','presentation','clinical','education','about','treatment','diagnosis','ncp'
]);
const SEARCH_TYPO_ALIASES: Record<string,string> = {
  miocardial:'myocardial', mycardial:'myocardial',
  pneumona:'pneumonia',neontal:'neonatal',gastritits:'gastritis',
  hygine:'hygiene',managemnet:'management',managment:'management',
  transfussion:'transfusion',resusitation:'resuscitation'
};

function normalizeClinicalQuery(value:string):string {
  return normalizeCneVocabulary(value);
}
function wordsOf(value:string):string[] {
  return normalizeClinicalQuery(value).split(' ').filter(Boolean);
}
type SearchEntry = {title:string; texts:string[]; forms:string[]; tokens:string[][]; kind:string; nursingContext?:'condition'; educationType?:StandardizedCneSuggestion['educationType']; derivedFrom?:string};
const SEARCH_ENTRIES = (()=>{
  const map=new Map<string,SearchEntry>();
  function add(title:string,aliases:readonly string[],kind:string,nursingContext?:'condition',educationType?:StandardizedCneSuggestion['educationType'],derivedFrom?:string){
    const text=title.trim().replace(/\s+/g,' '),key=normalizeClinicalQuery(title);
    if (!key) return;
    const existing=map.get(key);
    if(existing){
      for(const alias of aliases)if(alias && !existing.texts.includes(alias))existing.texts.push(alias);
      if(nursingContext)existing.nursingContext=nursingContext;
      return;
    }
    map.set(key,{title:text,texts:[text,...aliases],forms:[],tokens:[],kind,nursingContext,educationType,derivedFrom});
  }
  const knownAbbr=new Set<string>();
  for(const term of STANDARDIZED_CNE_MASTER_SUGGESTIONS){
    const fullFormAbbr=term.derivedFrom?[]:[...term.title.matchAll(/\(([A-Za-z0-9-]+)\)/g)].map(m=>m[1]);
    add(term.title,[...term.aliases,...fullFormAbbr],term.kind,term.nursingContext,term.educationType,term.derivedFrom);
    for(const alias of term.aliases)knownAbbr.add(alias.toUpperCase());
    for(const match of term.title.matchAll(/\(([A-Za-z0-9-]+)\)/g))knownAbbr.add(match[1].toUpperCase());
  }
  for(const abbr of CLINICAL_ABBREVIATIONS){
    if(abbr.status!=='recognized'||abbr.meanings.length!==1||knownAbbr.has(abbr.short.toUpperCase()))continue;
    const meaning=abbr.meanings[0].trim();
    if(!meaning||meaning.length<4||/^(?:unknown|not applicable)/i.test(meaning))continue;
    const title=meaning.replace(/\b[a-z]/g,c=>c.toUpperCase())+` (${abbr.short})`;
    add(title,[abbr.short,meaning],'term');
  }
  return [...map.values()].map(e=>({...e,forms:e.texts.map(normalizeClinicalQuery),tokens:e.texts.map(wordsOf)}));
})();
// Inverted token/prefix index; each query touches only candidates matching every
// word. Final scoring still checks a single alias/title, not mixed alias fragments.
const TOKEN_INDEX=new Map<string,Set<number>>();
const EXACT_INDEX=new Map<string,Set<number>>();
function indexAdd(index:Map<string,Set<number>>,key:string,id:number){
  if(!key)return; let set=index.get(key); if(!set){set=new Set();index.set(key,set);} set.add(id);
}
SEARCH_ENTRIES.forEach((entry,id)=>{
  for(const form of entry.forms)indexAdd(EXACT_INDEX,form,id);
  for(const tokens of entry.tokens)for(const token of tokens){
    indexAdd(TOKEN_INDEX,token,id);
    for(let i=3;i<token.length;i++)indexAdd(TOKEN_INDEX,token.slice(0,i),id);
  }
});
function candidateIds(words:string[]):Set<number>{
  if(!words.length)return new Set();
  const sets=words.map(w=>TOKEN_INDEX.get(w));
  if(sets.some(s=>!s))return new Set();
  const ordered=(sets as Set<number>[]).sort((a,b)=>a.size-b.size);
  return new Set([...ordered[0]].filter(id=>ordered.every(set=>set.has(id))));
}

/** Topic-style preferences are separate from clinical diagnosis/abbreviation parsing. */
function topicIntent(raw:string):'nursing-care'|'care-plan'|'case'|'education'|'general'{
  if(/\b(?:ncp|care\s+plan|plan\s+of\s+care)\b/i.test(raw))return 'care-plan';
  if(/\b(?:case(?:\s+(?:study|presentation|report))?|present\s+a\s+case)\b/i.test(raw))return 'case';
  if(/\b(?:nursing\s+(?:care|management)|care\s+of|patient\s+care|management\s+of|care\s+for)\b/i.test(raw))return 'nursing-care';
  if(/\b(?:patient\s+education|health\s+education|counselling)\b/i.test(raw))return 'education';
  return 'general';
}
function suggestedNursingTitles(diagnosis:string):{title:string;purpose:string}[]{
  return [
    {title:`Nursing Care of Patients with ${diagnosis}`,purpose:'nursing-care'},
    {title:`Nursing Care Plan for Patients with ${diagnosis}`,purpose:'care-plan'},
    {title:`Case Presentation: ${diagnosis}`,purpose:'case'},
    {title:`${diagnosis}: Clinical Management and Patient Education`,purpose:'education'}
  ];
}
function scoreSuggestion(entry:SearchEntry,query:string,queryWords:string[]):number {
  let best=-1;
  for(let i=0;i<entry.forms.length;i++){
    const form=entry.forms[i],tokens=entry.tokens[i];
    let score=-1;
    if(form===query)score=i===0?3000:2700;
    else if(form.startsWith(query+' '))score=i===0?2150:2050;
    else if(form.startsWith(query)&&query.length>=3&&query!=='fall')score=i===0?1900:1820;
    else if(queryWords.length && queryWords.every(q=>tokens.some(t=>t===q||(q.length>=3&&q!=='fall'&&t.startsWith(q))))){
      const exactMatches=queryWords.filter(q=>tokens.includes(q)).length;
      score=700+exactMatches*80+(i===0?90:15)+(entry.kind==='cne-topic'?18:0)-Math.min(tokens.length,40);
    }
    best=Math.max(best,score);
  }
  // Education-focus records should not crowd out direct clinical concepts.
  return best<0?best:best-(entry.derivedFrom&&best<2700?300:0);
}
const RELATED_TOPICS:Record<string,readonly string[]>={
  'sepsis':['Sepsis Screening and Early Recognition','Sepsis Nursing Monitoring and Escalation','Sepsis Screening','Sepsis Recognition and Management'],
  'pressure injury':['Pressure Injury Prevention','Pressure Injury Staging','Pressure Injury Risk Assessment','Pressure Injury Dressing and Management'],
  'oral hygiene':['Mouth Care for Unconscious Patients','Oral Care for Ventilated Patients','Oral Assessment','Oral Mucositis Care'],
  'peripheral intravenous cannulation':['Peripheral Intravenous Catheter Care','Intravenous Infiltration','Extravasation Management'],
  'insulin therapy':['Insulin Pen Technique','Hypoglycemia Recognition and Management','Hypoglycemia Prevention'],
  'fall prevention':['Fall Risk Assessment','Post-Fall Assessment','Geriatric Fall Prevention']
};
const TITLE_INDEX=new Map(SEARCH_ENTRIES.map(e=>[e.forms[0],e]));
const FOCUS_INDEX=new Map<string,SearchEntry[]>();
for(const e of SEARCH_ENTRIES)if(e.derivedFrom){const key=normalizeClinicalQuery(e.derivedFrom);const list=FOCUS_INDEX.get(key)||[];list.push(e);FOCUS_INDEX.set(key,list);}

/** Locally generated candidates; never writes educator input. */
export function suggestCneTopics(rawQuery: string, limit=5): TopicSuggestion[] {
  const raw=(rawQuery||'').trim();
  if(raw.length<2||limit<=0||/^Ms\.?($|\s)/.test(raw))return [];
  const full=normalizeClinicalQuery(raw);
  if(!full)return [];
  const typedWords=full.split(' ').map(word=>SEARCH_TYPO_ALIASES[word]||CLINICAL_SPELLING_CORRECTIONS[word]||word).flatMap(wordsOf);
  const exactQuery=typedWords.join(' ');
  const significant=typedWords.filter(word=>!GENERIC_QUERY_WORDS.has(word));
  const intent=topicIntent(raw);
  const coreQuery=significant.join(' ');
  const ambiguity=needsTopicClarification(raw);
  const unresolved=ambiguity.length>0;
  const pool=new Map<string,{text:string;score:number}>();
  const offer=(text:string,score:number)=>{
    const key=normalizeClinicalQuery(text),existing=pool.get(key);
    if(!existing||existing.score<score)pool.set(key,{text,score});
  };
  const strict=candidateIds(typedWords);
  // Generic-only topics are real nursing subjects. For multiword queries keep
  // clinical modifiers unless a recognized title intent needs the core phrase.
  const useCore=significant.length>0 && (intent!=='general'||strict.size===0||typedWords[0]==='patient'||typedWords[0]==='patients');
  const ids=new Set([...strict,...(EXACT_INDEX.get(exactQuery)||[]),...(useCore?candidateIds(significant):[])]);
  const exactAbbr=abbrMap.has(raw.toUpperCase()) && (raw===raw.toUpperCase()||!STRICT_UPPERCASE_ONLY.has(raw.toUpperCase())) && EXACT_INDEX.has(full);
  for(const id of ids){
    const entry=SEARCH_ENTRIES[id];
    if(exactAbbr&&!EXACT_INDEX.get(full)!.has(id))continue;
    const exactRelevance=scoreSuggestion(entry,exactQuery,typedWords);
    const coreRelevance=useCore?scoreSuggestion(entry,coreQuery,significant):-1;
    const relevance=Math.max(exactRelevance,coreRelevance<0?-1:coreRelevance-(intent==='general'&&exactQuery!==coreQuery?100:0));
    if(relevance<0)continue;
    const direct=exactRelevance>=2700;
    const preferredTitleScore=intent==='general'||direct ? relevance : relevance-450;
    offer(entry.title,preferredTitleScore);
    if(intent==='general'&&!unresolved&&relevance>=2600){
      const related=RELATED_TOPICS[entry.forms[0]]||[];
      related.forEach((title,i)=>{const found=TITLE_INDEX.get(normalizeClinicalQuery(title));if(found)offer(found.title,relevance-220-i*70);});
    }
    if(!unresolved&&intent==='general'&&relevance>=2600&&!entry.derivedFrom&&!entry.nursingContext){
      for(const [i,focus] of (FOCUS_INDEX.get(entry.forms[0])||[]).entries())offer(focus.title,relevance-600-i*80);
    }
    if(unresolved||entry.nursingContext!=='condition')continue;
    // A core diagnosis exact/prefix hit outranks more specific untyped diseases.
    const highlyRelevant=Math.min(relevance,3000);
    for(const [i,variant] of suggestedNursingTitles(entry.title).entries()){
      const preferred=intent!=='general' && variant.purpose===intent;
      const boost=intent==='general' ? -400-i*110 :
        preferred ? 1250 : (intent==='nursing-care'&&variant.purpose==='care-plan') ? 950 :
          (intent==='care-plan'&&variant.purpose==='nursing-care') ? 780 : -500-i*90;
      offer(variant.title,highlyRelevant+boost);
    }
  }
  // For exact unresolved abbreviations, show only documented direct meanings;
  // never manufacture nursing plans around an assumed meaning.
  if(unresolved&&ambiguity.some(a=>normalizeClinicalQuery(a.short)===full)){
    for(const id of EXACT_INDEX.get(full)||[]){const entry=SEARCH_ENTRIES[id]; if(!entry.derivedFrom)offer(entry.title,4000);}
  }
  return [...pool.values()].sort((a,b)=>b.score-a.score||a.text.length-b.text.length||a.text.localeCompare(b.text))
    .slice(0,Math.floor(limit)).map(({text})=>({text}));
}
