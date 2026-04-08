import { franc } from "franc-min";

const iso3ToName: Record<string, string> = {
  eng: "English",
  spa: "Spanish",
  fra: "French",
  deu: "German",
  ita: "Italian",
  por: "Portuguese",
  nld: "Dutch",
  swe: "Swedish",
  dan: "Danish",
  fin: "Finnish",
  nor: "Norwegian",
  ron: "Romanian",
  pol: "Polish",
  ces: "Czech",
  slk: "Slovak",
  hun: "Hungarian",
  tur: "Turkish",
  ara: "Arabic",
  heb: "Hebrew",
  hin: "Hindi",
  ben: "Bengali",
  tam: "Tamil",
  tel: "Telugu",
  mar: "Marathi",
  urd: "Urdu",
  rus: "Russian",
  ukr: "Ukrainian",
  ell: "Greek",
  zho: "Chinese",
  jpn: "Japanese",
  kor: "Korean",
  vie: "Vietnamese",
  tha: "Thai",
  ind: "Indonesian"
};

export function detectLanguageName(input: string): string {
  const code = franc(input, { minLength: 8 });
  if (!code || code === "und") return "English";
  return iso3ToName[code] ?? "English";
}

