// Shared language resources and allowlisted keyword maps for the AI assistants.
// Nothing here touches the database or external providers.

const SPECIALIZATION_SYNONYMS = {
  'general medicine': ['general medicine', 'general physician', 'physician', 'general doctor', 'family doctor', 'family medicine', 'internal medicine', 'general', 'सामान्य चिकित्सक', 'फिजिशियन'],
  dermatology: ['dermatology', 'dermatologist', 'skin', 'skin specialist', 'acne', 'rash', 'hair fall', 'त्वचा', 'स्किन', 'चर्म रोग', 'डर्मेटोलॉजिस्ट', 'त्वचा रोग विशेषज्ञ'],
  cardiology: ['cardiology', 'cardiologist', 'heart', 'cardiac', 'हृदय', 'दिल', 'कार्डियोलॉजी', 'कार्डियोलॉजिस्ट', 'हृदय रोग विशेषज्ञ'],
  pediatrics: ['pediatrics', 'paediatrics', 'pediatrician', 'child specialist', 'child doctor', 'children', 'baby', 'kids', 'बच्चों', 'शिशु', 'बाल रोग', 'बाल रोग विशेषज्ञ', 'पीडियाट्रिशियन'],
  neurology: ['neurology', 'neurologist', 'brain', 'migraine', 'neuro', 'तंत्रिका', 'न्यूरोलॉजी', 'न्यूरोलॉजिस्ट'],
  orthopaedics: ['orthopaedics', 'orthopedics', 'orthopaedic', 'orthopedic', 'bone', 'joint', 'knee', 'back pain', 'हड्डी', 'जोड़', 'ऑर्थोपेडिक', 'हड्डी रोग विशेषज्ञ'],
  gynecology: ['gynecology', 'gynaecology', 'gynecologist', 'gynaecologist', 'women', 'pregnancy', 'स्त्री रोग', 'महिला', 'स्त्री रोग विशेषज्ञ', 'गायनेकोलॉजिस्ट'],
  ent: ['ent', 'ear nose throat', 'ear', 'nose', 'throat', 'कान', 'नाक', 'गला', 'कान नाक गला', 'ईएनटी'],
  ophthalmology: ['ophthalmology', 'ophthalmologist', 'eye', 'eye specialist', 'eyes', 'आँख', 'नेत्र', 'आँखों के डॉक्टर', 'नेत्र रोग विशेषज्ञ'],
  dentistry: ['dentistry', 'dentist', 'dental', 'tooth', 'teeth', 'दांत', 'दंत चिकित्सक', 'डेंटिस्ट'],
  gastroenterology: ['gastroenterology', 'gastroenterologist', 'stomach', 'gut', 'acidity', 'liver', 'पेट', 'गैस्ट्रो', 'गैस्ट्रोएंटेरोलॉजिस्ट', 'पेट के रोग विशेषज्ञ'],
  endocrinology: ['endocrinology', 'endocrinologist', 'diabetes', 'thyroid', 'hormone', 'मधुमेह', 'थायराइड', 'एंडोक्रिनोलॉजिस्ट'],
  nephrology: ['nephrology', 'nephrologist', 'kidney', 'किडनी', 'गुर्दा', 'किडनी विशेषज्ञ', 'नेफ्रोलॉजिस्ट'],
  pulmonology: ['pulmonology', 'pulmonologist', 'lung', 'asthma', 'chest', 'फेफड़े', 'सांस', 'फेफड़ों के डॉक्टर', 'पल्मोनोलॉजिस्ट'],
  psychiatry: ['psychiatry', 'psychiatrist', 'mental health', 'depression', 'anxiety', 'मानसिक', 'मनोरोग विशेषज्ञ', 'साइकियाट्रिस्ट'],
  urology: ['urology', 'urologist', 'urine', 'prostate', 'यूरोलॉजिस्ट', 'मूत्र रोग विशेषज्ञ'],
  oncology: ['oncology', 'oncologist', 'cancer', 'कैंसर', 'ऑन्कोलॉजिस्ट'],
  rheumatology: ['rheumatology', 'rheumatologist', 'arthritis', 'गठिया', 'रुमेटोलॉजिस्ट'],
  'general surgery': ['general surgery', 'surgeon', 'surgery', 'सर्जरी', 'सर्जन'],
};

const SPECIALIZATION_LABELS_HI = {
  'general medicine': 'सामान्य चिकित्सा',
  dermatology: 'त्वचा रोग (डर्मेटोलॉजी)',
  cardiology: 'हृदय रोग (कार्डियोलॉजी)',
  pediatrics: 'बाल रोग (पीडियाट्रिक्स)',
  neurology: 'तंत्रिका रोग (न्यूरोलॉजी)',
  orthopaedics: 'हड्डी रोग (ऑर्थोपेडिक्स)',
  gynecology: 'स्त्री रोग',
  ent: 'कान, नाक, गला (ENT)',
  ophthalmology: 'नेत्र रोग',
  dentistry: 'दंत चिकित्सा',
  gastroenterology: 'पेट रोग',
  endocrinology: 'हार्मोन / मधुमेह रोग',
  nephrology: 'किडनी रोग',
  pulmonology: 'फेफड़ा रोग',
  psychiatry: 'मानसिक स्वास्थ्य',
};

const HINDI_ROMAN_HINTS = [
  'kya', 'kaise', 'kaisa', 'kab', 'kahan', 'kaha', 'kitne', 'kitna', 'mujhe', 'mera', 'meri', 'mere',
  'dawai', 'dawa', 'batao', 'bataiye', 'dikhao', 'dikhaao', 'chahiye', 'karna', 'karwana', 'hai', 'hain',
  'nahi', 'haan', 'aaj', 'kal', 'subah', 'shaam', 'dopahar', 'paas', 'aas', 'hospital', 'doctor', 'milna',
  'book', 'appointment', 'dard', 'bukhar', 'bimari', 'ilaj', 'salah', 'madad', 'namaste', 'radd', 'badalna',
  'samay', 'waqt', 'paisa', 'kamai', 'mahina', 'mahine', 'hafte', 'saal', 'sabse', 'zyada', 'kam', 'dikhaiye',
];

function detectLanguage(text, explicit) {
  if (explicit === 'en' || explicit === 'hi') return explicit;
  const value = String(text || '');
  if (/[\u0900-\u097F]/.test(value)) return 'hi';
  const words = value.toLowerCase().split(/[^a-z]+/).filter(Boolean);
  const hits = words.filter((word) => HINDI_ROMAN_HINTS.includes(word)).length;
  return hits >= 2 ? 'hi' : 'en';
}

const EMERGENCY_PATTERNS = [
  /\bchest\s*(pain|pressure|tightness|heaviness)\b/i,
  /\bheart\s*attack\b/i,
  /\b(can(?:no|')t|cannot|unable to|difficulty|trouble)\s*(in\s*)?breath(ing)?\b/i,
  /\bshort(ness)?\s*of\s*breath\b/i,
  /\bsevere\s*(bleeding|blood loss|head injury|burns?|pain)\b/i,
  /\bbleeding\s*(heavily|a lot|profusely|non[\s-]?stop)\b/i,
  /\b(unconscious|unresponsive|fainted|fainting|passed out|collapse[ds]?|seizure|convulsion|stroke|paralysis|slurred speech)\b/i,
  /\b(suicid(e|al)|self[\s-]?harm|overdose|poison(ing|ed)?)\b/i,
  /\b(bp|blood pressure)\s*(is\s*)?(very\s*)?(high|low)\s*(with|and)\s*(vomit|chest|breath|faint|vision)/i,
  /सीने\s*में\s*(तेज\s*)?(दर्द|दबाव|भारीपन)/,
  /दिल\s*का\s*दौरा/,
  /सांस\s*(नहीं|लेने\s*में\s*(तकलीफ|दिक्कत))/,
  /(बेहोश|दौरा|स्ट्रोक|लकवा|आत्महत्या|जहर|ज्यादा\s*खून|खून\s*बहना)/,
  /\bsaans\s*nahi\s*(aa|le)\s*(rahi|raha|pati|pat?\s*rahi)/i,
  /\bseene?\s*me(in|n)?\s*(tez\s*)?dard\b/i,
  /\bbeh[o]?sh\b/i,
  /\b(heart attack|stroke)\b/i,
  /\bsuicide\b/i,
];

const EMERGENCY_KEYWORDS = EMERGENCY_PATTERNS;

function isEmergency(text) {
  const value = String(text || '');
  return EMERGENCY_PATTERNS.some((pattern) => pattern.test(value));
}

// Requests for a diagnosis, prescription or medicine selection are not answered by the AI.
const DIAGNOSIS_PRESCRIPTION_PATTERNS = [
  /\b(do|did)\s+i\s+have\b/i,
  /\bdiagnos(e|is|ing)\s+(me|my|this|the)\b/i,
  /\bwhat\s+(disease|illness|condition|infection)\s+(do\s+i|i)\s+have\b/i,
  /\bwhat('s| is)\s+wrong\s+with\s+me\b/i,
  /\bam\s+i\s+(sick|ill|diabetic|pregnant|having)\b/i,
  /\bprescri(be|ption)\s+(me|for me|some)\b/i,
  /\b(which|what)\s+(medicine|medicines|tablet|tablets|drug|drugs|antibiotic|dose|dosage)\s+(should|shall|can|do|to)\s*(i|we)?\s*(take|use|have|le|leni)\b/i,
  /\b(medicine|dawai|dawa)\s*(batao|bataiye|bataye|suggest|for)\b/i,
  /\b(le|leni)\s+(chahiye|chaiye)\s*(dawai|dawa|medicine|tablet)?\b/i,
  /\b(treat|treating|cure)\s+(my|me|this|a|the)\b/i,
  /\b(dawai|dawa)\s*(kya|konsi|kaunsi|kaun\s*si|kitni|kitna)\b/i,
  /(कौन\s*सी|कौनसी|क्या)\s*(दवा|दवाई|गोली)/,
  /(मुझे|मुझको)\s*(क्या\s*बीमारी|कोई\s*बीमारी|दवा|दवाई)/,
  /(दवा|दवाई)\s*(बताओ|बताइए|बताएं|सुझाओ)/,
  /क्या\s*मुझे.*है/,
  /\b(kya mujhe|mujhe kya)\b.*\b(hai|bimari|dawai)\b/i,
];

function asksForDiagnosisOrPrescription(text) {
  return DIAGNOSIS_PRESCRIPTION_PATTERNS.some((pattern) => pattern.test(String(text || '')));
}

// Short, general explanations in English and Hindi. Never personal medical advice.
const MEDICAL_TERMS = [
  {
    key: 'cbc', aliases: ['cbc', 'complete blood count', 'hemogram', 'haemogram'],
    title: 'Complete Blood Count (CBC)', titleHi: 'पूर्ण रक्त गणना (CBC)',
    en: 'A CBC is a common blood test that counts and measures your red blood cells, white blood cells, haemoglobin and platelets. Doctors use it to look for anaemia, infection or clotting problems.',
    hi: 'CBC एक आम खून की जाँच है जिसमें लाल रक्त कोशिकाएँ, सफेद रक्त कोशिकाएँ, हीमोग्लोबिन और प्लेटलेट्स नापे जाते हैं। डॉक्टर इससे खून की कमी, संक्रमण या थक्के बनने की समस्या देखते हैं।',
  },
  {
    key: 'hemoglobin', aliases: ['hemoglobin', 'haemoglobin', 'hb'],
    title: 'Haemoglobin (Hb)', titleHi: 'हीमोग्लोबिन (Hb)',
    en: 'Haemoglobin is the iron-rich protein in red blood cells that carries oxygen around the body. Low levels can point to anaemia; your lab report has the reference range for you.',
    hi: 'हीमोग्लोबिन लाल रक्त कोशिकाओं में मौजूद प्रोटीन है जो शरीर में ऑक्सीजन पहुँचाता है। कम स्तर खून की कमी (एनीमिया) की ओर इशारा कर सकता है; रिपोर्ट में आपकी सामान्य सीमा लिखी होती है।',
  },
  {
    key: 'hba1c', aliases: ['hba1c', 'hb1ac', 'glycated hemoglobin', 'glycated haemoglobin', 'a1c'],
    title: 'HbA1c', titleHi: 'HbA1c',
    en: 'HbA1c estimates your average blood sugar over the last 2–3 months. It is commonly used to screen for or monitor diabetes. Ask your doctor what your target should be.',
    hi: 'HbA1c पिछले 2–3 महीनों का औसत रक्त शर्करा बताता है। इसका उपयोग मधुमेह की जाँच और निगरानी में होता है। अपना लक्ष्य अपने डॉक्टर से पूछें।',
  },
  {
    key: 'blood-pressure', aliases: ['blood pressure', 'bp', 'hypertension', 'रक्तचाप', 'ब्लड प्रेशर', 'हाइपरटेंशन'],
    title: 'Blood Pressure & Hypertension', titleHi: 'रक्तचाप और उच्च रक्तचाप',
    en: 'Blood pressure is the force of blood pushing against your artery walls. Hypertension means it stays higher than healthy levels over time, which can strain the heart, brain and kidneys. It often has no symptoms, so regular checks matter.',
    hi: 'रक्तचाप वह दबाव है जो खून धमनियों की दीवारों पर डालता है। उच्च रक्तचाप (हाइपरटेंशन) का मतलब है कि यह लंबे समय तक सामान्य से ज्यादा रहता है, जिससे हृदय, दिमाग और किडनी पर दबाव पड़ सकता है। अक्सर इसके लक्षण नहीं होते, इसलिए नियमित जाँच जरूरी है।',
  },
  {
    key: 'diabetes', aliases: ['diabetes', 'blood sugar', 'sugar', 'मधुमेह', 'डायबिटीज', 'शुगर'],
    title: 'Diabetes', titleHi: 'मधुमेह (डायबिटीज)',
    en: 'Diabetes is a condition where blood sugar stays high because the body does not make enough insulin or cannot use it well. Management usually involves diet, activity, regular monitoring and medicines advised by a doctor.',
    hi: 'मधुमेह (डायबिटीज) में रक्त शर्करा ज्यादा रहती है क्योंकि शरीर पर्याप्त इंसुलिन नहीं बनाता या उसका सही उपयोग नहीं कर पाता। इसे खानपान, व्यायाम, नियमित जाँच और डॉक्टर की सलाह से नियंत्रित किया जाता है।',
  },
  {
    key: 'bmi', aliases: ['bmi', 'body mass index'],
    title: 'Body Mass Index (BMI)', titleHi: 'बॉडी मास इंडेक्स (BMI)',
    en: 'BMI is a rough screening measure calculated from height and weight. It is not a full picture of health — muscle mass, waist size and fitness also matter. Your doctor can interpret it with your other details.',
    hi: 'BMI ऊंचाई और वजन से निकाला गया एक शुरुआती अनुमान है। यह सेहत की पूरी तस्वीर नहीं है — मांसपेशियाँ, कमर और फिटनेस भी मायने रखते हैं। डॉक्टर इसे बाकी जानकारी के साथ समझते हैं।',
  },
  {
    key: 'ecg', aliases: ['ecg', 'ekg', 'electrocardiogram'],
    title: 'ECG (Electrocardiogram)', titleHi: 'ईसीजी (ECG)',
    en: 'An ECG is a quick, painless test that records the heart\'s electrical activity using small stickers on the chest. It helps doctors check heart rhythm and look for signs of strain or reduced blood flow.',
    hi: 'ECG एक तेज और दर्दरहित जाँच है जो छाती पर लगे छोटे सेंसर से हृदय की विद्युत गतिविधि दर्ज करती है। इससे डॉक्टर धड़कन की लय और हृदय पर दबाव के संकेत देखते हैं।',
  },
  {
    key: 'mri', aliases: ['mri', 'magnetic resonance'],
    title: 'MRI Scan', titleHi: 'एमआरआई स्कैन',
    en: 'MRI uses strong magnets and radio waves (no X-rays) to create detailed pictures of soft tissues such as the brain, joints and spine. It is painless but noisy and can take 15–60 minutes.',
    hi: 'एमआरआई शक्तिशाली चुंबक और रेडियो तरंगों से शरीर के नरम हिस्सों जैसे दिमाग, जोड़ और रीढ़ की विस्तृत तस्वीरें बनाता है। इसमें एक्स-रे नहीं होते, कोई दर्द नहीं होता और इसमें 15–60 मिनट लग सकते हैं।',
  },
  {
    key: 'ct-scan', aliases: ['ct scan', 'ct-scan', 'cat scan', 'computed tomography', 'सीटी स्कैन'],
    title: 'CT Scan', titleHi: 'सीटी स्कैन',
    en: 'A CT scan combines several X-ray images taken from different angles to show bones and organs in cross-section. It is faster than an MRI and is often used in emergencies.',
    hi: 'सीटी स्कैन कई कोणों से लिए गए एक्स-रे चित्रों को जोड़कर हड्डियों और अंगों की क्रॉस-सेक्शन तस्वीरें बनाता है। यह एमआरआई से तेज होता है और आपात स्थिति में अक्सर उपयोग होता है।',
  },
  {
    key: 'ultrasound', aliases: ['ultrasound', 'sonography', 'sonogram', 'usg', 'अल्ट्रासाउंड', 'सोनोग्राफी'],
    title: 'Ultrasound (Sonography)', titleHi: 'अल्ट्रासाउंड (सोनोग्राफी)',
    en: 'Ultrasound uses sound waves to produce live pictures of organs, blood flow and unborn babies. It is painless, has no radiation and is often used to check the abdomen, pelvis and heart.',
    hi: 'अल्ट्रासाउंड ध्वनि तरंगों से अंगों, रक्त प्रवाह और गर्भ में शिशु की तस्वीरें बनाता है। इसमें दर्द या विकिरण नहीं होता और इसका उपयोग पेट, श्रोणि और हृदय की जाँच में होता है।',
  },
  {
    key: 'lipid-profile', aliases: ['lipid profile', 'lipid', 'cholesterol', 'triglycerides', 'hdl', 'ldl', 'कोलेस्ट्रॉल'],
    title: 'Lipid Profile & Cholesterol', titleHi: 'लिपिड प्रोफ़ाइल और कोलेस्ट्रॉल',
    en: 'A lipid profile measures fats in the blood such as total cholesterol, LDL, HDL and triglycerides. Higher LDL or triglycerides can raise heart risk over time. Your report lists the reference range used by that lab.',
    hi: 'लिपिड प्रोफ़ाइल खून में मौजूद चर्बी जैसे कुल कोलेस्ट्रॉल, LDL, HDL और ट्राइग्लिसराइड्स नापती है। ज्यादा LDL या ट्राइग्लिसराइड्स समय के साथ हृदय जोखिम बढ़ा सकते हैं। रिपोर्ट में उस लैब की सामान्य सीमा लिखी होती है।',
  },
  {
    key: 'thyroid', aliases: ['thyroid', 'tsh', 't3', 't4', 'thyroid profile', 'थायराइड'],
    title: 'Thyroid Profile (TSH, T3, T4)', titleHi: 'थायरॉइड प्रोफ़ाइल (TSH, T3, T4)',
    en: 'Thyroid tests measure hormones that control how fast your body uses energy. TSH is the usual first screening test; high or low results are interpreted by your doctor alongside symptoms.',
    hi: 'थायरॉइड जाँच वे हार्मोन नापती है जो शरीर की ऊर्जा के उपयोग की गति तय करते हैं। TSH आमतौर पर पहली जाँच होती है; इसके सामान्य से कम या ज्यादा नतीजों को डॉक्टर लक्षणों के साथ देखते हैं।',
  },
  {
    key: 'lft', aliases: ['liver function', 'lft', 'sgpt', 'sgot', 'alt', 'ast', 'bilirubin', 'जिगर'],
    title: 'Liver Function Test (LFT)', titleHi: 'लिवर फंक्शन टेस्ट (LFT)',
    en: 'An LFT is a group of blood tests (such as bilirubin, ALT/SGPT and AST/SGOT) that check how well the liver is working and whether it is irritated or injured.',
    hi: 'LFT खून की कई जाँचों (जैसे बिलीरुबिन, ALT/SGPT और AST/SGOT) का समूह है जो बताता है कि लिवर कितनी अच्छी तरह काम कर रहा है और उसमें कोई जलन या चोट तो नहीं है।',
  },
  {
    key: 'kft', aliases: ['kidney function', 'kft', 'rft', 'creatinine', 'urea', 'egfr', 'गुर्दा'],
    title: 'Kidney Function Test (KFT/RFT)', titleHi: 'किडनी फंक्शन टेस्ट (KFT/RFT)',
    en: 'KFT (also called RFT) measures waste products such as creatinine and urea in the blood to see how well the kidneys are filtering. It is often checked with electrolytes and urine tests.',
    hi: 'KFT (जिसे RFT भी कहते हैं) खून में क्रिएटिनिन और यूरिया जैसे अपशिष्ट नापता है ताकि पता चले कि किडनी कितनी अच्छी तरह छान रही है। इसे अक्सर इलेक्ट्रोलाइट्स और पेशाब की जाँच के साथ देखा जाता है।',
  },
  {
    key: 'vitamin-d', aliases: ['vitamin d', 'vit d', '25-oh', 'cholecalciferol', 'विटामिन डी'],
    title: 'Vitamin D', titleHi: 'विटामिन डी',
    en: 'Vitamin D helps the body absorb calcium and keeps bones strong. Sunlight is the main natural source; levels vary with diet, skin tone and sun exposure. Supplements should follow a doctor\'s advice.',
    hi: 'विटामिन डी शरीर को कैल्शियम सोखने और हड्डियों को मजबूत रखने में मदद करता है। धूप मुख्य प्राकृतिक स्रोत है; इसका स्तर खानपान, त्वचा और धूप के संपर्क पर निर्भर करता है। सप्लीमेंट डॉक्टर की सलाह से ही लें।',
  },
  {
    key: 'anaemia', aliases: ['anemia', 'anaemia', 'खून की कमी', 'एनीमिया'],
    title: 'Anaemia', titleHi: 'खून की कमी (एनीमिया)',
    en: 'Anaemia means having fewer healthy red blood cells or less haemoglobin than normal, so less oxygen reaches tissues. It has many causes, including iron deficiency; a doctor can find the cause with tests.',
    hi: 'एनीमिया में सामान्य से कम स्वस्थ लाल रक्त कोशिकाएँ या हीमोग्लोबिन होता है, जिससे ऊतकों तक कम ऑक्सीजन पहुँचती है। इसके कई कारण हो सकते हैं, जैसे आयरन की कमी; डॉक्टर जाँच से कारण पता करते हैं।',
  },
  {
    key: 'migraine', aliases: ['migraine', 'माइग्रेन'],
    title: 'Migraine', titleHi: 'माइग्रेन',
    en: 'Migraine is a neurological condition causing repeated headaches, often on one side, sometimes with nausea or light sensitivity. Triggers vary by person; recurring headaches should be evaluated by a doctor.',
    hi: 'माइग्रेन एक तंत्रिका संबंधी स्थिति है जिसमें बार-बार अक्सर एक तरफ सिरदर्द होता है, कभी-कभी मतली या रोशनी से परेशानी के साथ। इसके कारण हर व्यक्ति में अलग होते हैं; बार-बार सिरदर्द की जाँच डॉक्टर से करानी चाहिए।',
  },
  {
    key: 'fever', aliases: ['fever', 'bukhar', 'बुखार'],
    title: 'Fever', titleHi: 'बुखार',
    en: 'Fever is a temporary rise in body temperature, most often a sign that the body is fighting an infection. Rest and fluids help; a doctor should evaluate high, persistent or worsening fever, especially with breathlessness or confusion.',
    hi: 'बुखार शरीर के तापमान का अस्थायी बढ़ना है, अक्सर यह संक्रमण से लड़ने का संकेत होता है। आराम और तरल पदार्थ मदद करते हैं; तेज, लंबे समय तक रहने वाला या बढ़ता बुखार, खासकर सांस फूलने या बेहोशी के साथ, डॉक्टर से दिखाना चाहिए।',
  },
  {
    key: 'asthma', aliases: ['asthma', 'दमा', 'अस्थमा'],
    title: 'Asthma', titleHi: 'अस्थमा (दमा)',
    en: 'Asthma is a long-term condition where the airways become inflamed and narrow, causing wheeze, cough or breathlessness that comes and goes. It is managed with an action plan and inhalers prescribed by a doctor.',
    hi: 'अस्थमा में श्वास नलियाँ सूजकर सँकरी हो जाती हैं, जिससे आती-जाती घरघराहट, खांसी या सांस फूलना होता है। इसे डॉक्टर द्वारा बनाई गई योजना और इनहेलर से नियंत्रित किया जाता है।',
  },
  {
    key: 'pregnancy', aliases: ['pregnancy', 'antenatal', 'prenatal', 'गर्भावस्था', 'प्रेग्नेंसी'],
    title: 'Antenatal Care', titleHi: 'गर्भावस्था की देखभाल',
    en: 'Antenatal care is the schedule of check-ups, scans and blood tests during pregnancy to keep the mother and baby healthy. Regular visits help catch and manage problems early.',
    hi: 'प्रसवपूर्व देखभाल गर्भावस्था के दौरान नियमित जाँच, सोनोग्राफी और खून की जाँचों की योजना है ताकि माँ और शिशु स्वस्थ रहें। नियमित जाँच से समस्याएँ जल्दी पकड़ में आती हैं।',
  },
  {
    key: 'vaccination', aliases: ['vaccination', 'vaccine', 'immunization', 'immunisation', 'टीका', 'टीकाकरण', 'वैक्सीन'],
    title: 'Vaccination (Immunisation)', titleHi: 'टीकाकरण (वैक्सीन)',
    en: 'Vaccines train the immune system to recognise and fight specific infections. Children and adults follow age-based schedules; a doctor can tell you which vaccines are due for you or your child.',
    hi: 'वैक्सीन शरीर की रोग-प्रतिरोधक क्षमता को किसी विशेष संक्रमण को पहचानकर लड़ना सिखाती है। बच्चों और बड़ों के लिए उम्र के अनुसार टीकों की सूची होती है; डॉक्टर बता सकते हैं कि आपके या बच्चे के कौन-से टीके बाकी हैं।',
  },
];

// Short general wellness tips by topic (non-diagnostic, lifestyle-level information).
const WELLNESS_TOPICS = [
  {
    key: 'hydration',
    pattern: /\b(hydrat(e|ion)|water intake|drink (enough )?water|पानी|हाइड्रेशन)\b/i,
    en: 'Staying well hydrated supports energy, digestion and kidney health. Sip water through the day, and drink more in hot weather or while exercising. Oral rehydration solution helps after fluid loss from vomiting or diarrhoea.',
    hi: 'पर्याप्त पानी पीना ऊर्जा, पाचन और किडनी के लिए अच्छा है। दिनभर थोड़ा-थोड़ा पानी पिएँ, गर्मी या व्यायाम में ज्यादा। उल्टी या दस्त के बाद ORS घोल मदद करता है।',
  },
  {
    key: 'sleep',
    pattern: /\b(sleep|insomnia|neend|नींद)\b/i,
    en: 'Most adults do best with 7–9 hours of sleep at consistent times. Keep a regular wind-down routine, limit late caffeine and screens, and keep the bedroom dark and quiet. Long-standing sleep problems deserve a doctor\'s review.',
    hi: 'ज़्यादातर वयस्कों के लिए रोज़ 7–9 घंटे की नींद और एक ही समय पर सोना-जागना अच्छा रहता है। सोने से पहले स्क्रीन और देर की चाय-कॉफी कम करें, कमरा अंधेरा और शांत रखें। लंबे समय की नींद की समस्या डॉक्टर को दिखाएँ।',
  },
  {
    key: 'exercise',
    pattern: /\b(exercise|workout|physical activity|walking|yoga|व्यायाम|योग|कसरत)\b/i,
    en: 'Regular activity such as brisk walking, cycling or yoga supports heart health, mood and blood sugar. Aim for about 150 minutes of moderate activity a week, and break up long sitting time. Start gently if you have been inactive or have a health condition.',
    hi: 'तेज चलना, साइकिल चलाना या योग जैसी नियमित गतिविधि हृदय, मूड और शुगर के लिए अच्छी है। हफ्ते में लगभग 150 मिनट मध्यम व्यायाम का लक्ष्य रखें और लंबे समय तक बैठे न रहें। कोई बीमारी हो तो शुरुआत धीरे-धीरे करें।',
  },
  {
    key: 'nutrition',
    pattern: /\b(diet|nutrition|healthy eating|balanced diet|khana|khana peena|आहार|खानपान|डाइट)\b/i,
    en: 'A balanced plate has plenty of vegetables and fruit, whole grains, pulses or lean protein, and limited fried, sugary and very salty foods. Portion size and regular meal times matter as much as what you eat.',
    hi: 'संतुलित थाली में सब्जियाँ, फल, साबुत अनाज, दालें या प्रोटीन ज्यादा हों और तला-भुना, मीठा व ज्यादा नमकीन खाना कम। क्या खाते हैं, उतना ही महत्वपूर्ण है कितना और कब खाते हैं।',
  },
  {
    key: 'stress',
    pattern: /\b(stress|anxiety|mental health|meditation|breathing exercise|तनाव|चिंता|मानसिक)\b/i,
    en: 'Stress is a normal response, but lasting stress can affect sleep, appetite and blood pressure. Slow breathing, regular movement, talking to someone you trust and limiting stimulants can help. If low mood or anxiety is affecting daily life, please speak to a doctor or counsellor.',
    hi: 'तनाव सामान्य प्रतिक्रिया है, पर लंबे समय का तनाव नींद, भूख और रक्तचाप पर असर डाल सकता है। धीमी सांस, नियमित व्यायाम, किसी अपने से बात और उत्तेजक पदार्थों में कमी मदद करती है। अगर उदासी या चिंता रोज़मर्रा की जिंदगी प्रभावित कर रही है तो डॉक्टर या काउंसलर से बात करें।',
  },
  {
    key: 'smoking',
    pattern: /\b(smok(e|ing)|tobacco|quit smoking|धूम्रपान|सिगरेट|तंबाकू)\b/i,
    en: 'Stopping tobacco is one of the biggest single gains for heart and lung health at any age. A quit date, support from family or a cessation programme, and a doctor\'s advice on nicotine replacement can help. Relapses are common — keep trying.',
    hi: 'किसी भी उम्र में तंबाकू छोड़ना हृदय और फेफड़ों के लिए सबसे बड़े फायदों में से एक है। छोड़ने की तारीख तय करें, परिवार या किसी प्रोग्राम से मदद लें और निकोटीन रिप्लेसमेंट के लिए डॉक्टर से सलाह लें। बीच में दोबारा शुरू हो जाना आम है — कोशिश जारी रखें।',
  },
  {
    key: 'hygiene',
    pattern: /\b(hygiene|hand ?wash|sanitiz|सफाई|हाथ धो)\b/i,
    en: 'Washing hands with soap for about 20 seconds before eating and after using the toilet prevents many infections. Cover coughs and sneezes, and keep shared surfaces clean.',
    hi: 'खाने से पहले और शौच के बाद करीब 20 सेकंड साबुन से हाथ धोने से कई संक्रमण रुकते हैं। खांसी-छींक मुँह या कोहनी में ढकें और साझा सतहें साफ रखें।',
  },
  {
    key: 'vaccines',
    pattern: /\b(vaccin|immuni|टीका|टीकाकरण)\b/i,
    en: 'Vaccines are one of the most effective ways to prevent serious illness for children and adults. Ask your doctor which vaccines are recommended for your age and health conditions.',
    hi: 'टीके बच्चों और बड़ों में गंभीर बीमारियों से बचाव के सबसे प्रभावी तरीकों में से हैं। अपने डॉक्टर से पूछें कि आपकी उम्र और सेहत के हिसाब से कौन-से टीके सुझाए जाते हैं।',
  },
];

const NAV_TARGETS = [
  { key: 'book', pattern: /\b(book|booking|naya appointment|new appointment|schedule (a )?visit|अपॉइंटमेंट बुक|बुकिंग)\b/i, to: '/book', labelEn: 'Book a visit', labelHi: 'विज़िट बुक करें' },
  { key: 'doctors', pattern: /\b(find (a )?doctor|find doctors|doctor directory|search doctors|डॉक्टर खोजें|डॉक्टर ढूंढ)\b/i, to: '/doctors', labelEn: 'Find doctors', labelHi: 'डॉक्टर खोजें' },
  { key: 'nearby', pattern: /\b(nearby|near me|closest hospital|hospitals? near|clinics? near|पास के अस्पताल|आसपास)\b/i, to: '/nearby', labelEn: 'Find care nearby', labelHi: 'आस-पास देखभाल' },
  { key: 'appointments', pattern: /\b(my appointments|upcoming appointments|view appointments|appointment list|मेरे अपॉइंटमेंट)\b/i, to: '/appointments', labelEn: 'My appointments', labelHi: 'मेरे अपॉइंटमेंट' },
  { key: 'records', pattern: /\b(health records|medical records|prescriptions?|lab reports?|my records|हेल्थ रिकॉर्ड|पर्चे|रिपोर्ट)\b/i, to: '/records', labelEn: 'Health records', labelHi: 'हेल्थ रिकॉर्ड' },
  { key: 'billing', pattern: /\b(billing|bill|invoice|payment history|pay bill|बिल|भुगतान)\b/i, to: '/billing', labelEn: 'Billing & payments', labelHi: 'बिलिंग और भुगतान' },
  { key: 'profile', pattern: /\b(profile|my details|settings|account details|प्रोफ़ाइल|प्रोफाइल)\b/i, to: '/profile', labelEn: 'Profile & settings', labelHi: 'प्रोफ़ाइल और सेटिंग्स' },
  { key: 'overview', pattern: /\b(dashboard|overview|home page|main page|डैशबोर्ड|होम)\b/i, to: '/app', labelEn: 'Overview', labelHi: 'ओवरव्यू' },
];

const NAV_KEYWORDS = NAV_TARGETS.map((target) => target.pattern);
const SUPPORTED_SPECIALIZATION_FALLBACK = Object.keys(SPECIALIZATION_SYNONYMS);

module.exports = {
  SPECIALIZATION_SYNONYMS,
  SPECIALIZATION_LABELS_HI,
  SUPPORTED_SPECIALIZATION_FALLBACK,
  HINDI_ROMAN_HINTS,
  detectLanguage,
  EMERGENCY_KEYWORDS,
  isEmergency,
  asksForDiagnosisOrPrescription,
  MEDICAL_TERMS,
  WELLNESS_TOPICS,
  NAV_TARGETS,
  NAV_KEYWORDS,
};
