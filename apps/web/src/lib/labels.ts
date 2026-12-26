import type { LabelLang } from "@/lib/notebook";

export const LABEL_LANG_OPTIONS: Array<{ code: LabelLang; label: string; native: string }> = [
  { code: "en", label: "English", native: "EN" },
  { code: "kn", label: "Kannada", native: "ಕನ್ನಡ" },
  { code: "ml", label: "Malayalam", native: "മലയാളം" },
  { code: "hi", label: "Hindi", native: "हिंदी" },
];

export interface PlantUiLabels {
  localName: string;
  taxonomy: string;
  conservationStatus: string;
  origin: string;
  native: string;
  exotic: string;
  campusLocation: string;
  habitat: string;
  nativeRegion: string;
  bloomingSeason: string;
  coordinates: string;
  openGoogleMaps: string;
  botanicalCharacteristics: string;
  distribution: string;
  ecologicalImportance: string;
  documentedUses: string;
  relatedFlora: string;
  readAloud: string;
  pronounce: string;
  save: string;
  saved: string;
  markVisited: string;
  visited: string;
  compare: string;
  inCompare: string;
  block: string;
}

export const PLANT_UI_LABELS: Record<LabelLang, PlantUiLabels> = {
  en: {
    localName: "Regional / local name",
    taxonomy: "Taxonomic Hierarchy",
    conservationStatus: "Conservation Status",
    origin: "Origin",
    native: "Native",
    exotic: "Exotic",
    campusLocation: "Campus Location",
    habitat: "Habitat",
    nativeRegion: "Native Region",
    bloomingSeason: "Blooming Season",
    coordinates: "Verified Coordinates",
    openGoogleMaps: "Open in Google Maps →",
    botanicalCharacteristics: "Botanical Characteristics",
    distribution: "Distribution",
    ecologicalImportance: "Ecological Importance",
    documentedUses: "Documented Uses",
    relatedFlora: "Related Campus Flora",
    readAloud: "Read Aloud",
    pronounce: "Pronounce scientific name",
    save: "Save",
    saved: "Saved",
    markVisited: "Mark Visited",
    visited: "Visited",
    compare: "Compare",
    inCompare: "In Compare",
    block: "Block",
  },
  kn: {
    localName: "ಸ್ಥಳೀಯ ಹೆಸರು",
    taxonomy: "ವರ್ಗೀಕರಣ ಶ್ರೇಣಿ",
    conservationStatus: "ಸಂರಕ್ಷಣಾ ಸ್ಥಿತಿ",
    origin: "ಮೂಲ",
    native: "ದೇಶೀಯ",
    exotic: "ವಿದೇಶೀಯ",
    campusLocation: "ಕ್ಯಾಂಪಸ್ ಸ್ಥಳ",
    habitat: "ಆವಾಸಸ್ಥಾನ",
    nativeRegion: "ಮೂಲ ಪ್ರದೇಶ",
    bloomingSeason: "ಹೂಬಿಡುವ ಕಾಲ",
    coordinates: "ದೃಢೀಕೃತ ನಿರ್ದೇಶಾಂಕಗಳು",
    openGoogleMaps: "Google Maps ನಲ್ಲಿ ತೆರೆಯಿರಿ →",
    botanicalCharacteristics: "ಸಸ್ಯಶಾಸ್ತ್ರೀಯ ಲಕ್ಷಣಗಳು",
    distribution: "ಹರಡುವಿಕೆ",
    ecologicalImportance: "ಪರಿಸರ ಮಹತ್ವ",
    documentedUses: "ದಾಖಲಿತ ಉಪಯೋಗಗಳು",
    relatedFlora: "ಸಂಬಂಧಿತ ಕ್ಯಾಂಪಸ್ ಸಸ್ಯಗಳು",
    readAloud: "ಓದಿ ಕೇಳಿ",
    pronounce: "ವೈಜ್ಞಾನಿಕ ಹೆಸರು ಉಚ್ಚರಿಸಿ",
    save: "ಉಳಿಸಿ",
    saved: "ಉಳಿಸಲಾಗಿದೆ",
    markVisited: "ಭೇಟಿ ಗುರುತಿಸಿ",
    visited: "ಭೇಟಿ ನೀಡಲಾಗಿದೆ",
    compare: "ಹೋಲಿಸಿ",
    inCompare: "ಹೋಲಿಕೆಯಲ್ಲಿದೆ",
    block: "ಬ್ಲಾಕ್",
  },
  ml: {
    localName: "പ്രാദേശിക പേര്",
    taxonomy: "വർഗ്ഗീകരണ ശ്രേണി",
    conservationStatus: "സംരക്ഷണ നില",
    origin: "ഉത്ഭവം",
    native: "നാടൻ",
    exotic: "വിദേശി",
    campusLocation: "കാംപസ് സ്ഥാനം",
    habitat: "ആവാസവ്യവസ്ഥ",
    nativeRegion: "ജന്മപ്രദേശം",
    bloomingSeason: "പൂക്കുന്ന കാലം",
    coordinates: "സ്ഥിരീകരിച്ച നിർദ്ദേശാങ്കങ്ങൾ",
    openGoogleMaps: "Google Maps-ൽ തുറക്കുക →",
    botanicalCharacteristics: "സസ്യശാസ്ത്ര സവിശേഷതകൾ",
    distribution: "വ്യാപനം",
    ecologicalImportance: "പരിസ്ഥിതി പ്രാധാന്യം",
    documentedUses: "രേഖപ്പെടുത്തിയ ഉപയോഗങ്ങൾ",
    relatedFlora: "ബന്ധപ്പെട്ട കാംപസ് സസ്യങ്ങൾ",
    readAloud: "വായിച്ചു കേൾക്കുക",
    pronounce: "ശാസ്ത്രീയ നാമം ഉച്ചരിക്കുക",
    save: "സേവ്",
    saved: "സേവ് ചെയ്തു",
    markVisited: "സന്ദർശിച്ചത്",
    visited: "സന്ദർശിച്ചു",
    compare: "താരതമ്യം",
    inCompare: "താരതമ്യത്തിൽ",
    block: "ബ്ലോക്ക്",
  },
  hi: {
    localName: "स्थानीय नाम",
    taxonomy: "वर्गीकरण पदानुक्रम",
    conservationStatus: "संरक्षण स्थिति",
    origin: "उत्पत्ति",
    native: "देशज",
    exotic: "विदेशी",
    campusLocation: "परिसर स्थान",
    habitat: "आवास",
    nativeRegion: "मूल क्षेत्र",
    bloomingSeason: "पुष्पन मौसम",
    coordinates: "सत्यापित निर्देशांक",
    openGoogleMaps: "Google Maps में खोलें →",
    botanicalCharacteristics: "वनस्पति विशेषताएँ",
    distribution: "वितरण",
    ecologicalImportance: "पारिस्थितिक महत्व",
    documentedUses: "दस्तावेज़ीकृत उपयोग",
    relatedFlora: "संबंधित परिसर वनस्पति",
    readAloud: "सुनें",
    pronounce: "वैज्ञानिक नाम सुनें",
    save: "सहेजें",
    saved: "सहेजा गया",
    markVisited: "देखा गया",
    visited: "भ्रमण किया",
    compare: "तुलना",
    inCompare: "तुलना में",
    block: "ब्लॉक",
  },
};
