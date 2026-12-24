export type Category = '口语' | '口译';

export interface WordItem {
  id: string;
  category: string;
  es: string;
  zh: string;
  note: string;
  created_at: string;
  updated_at: string;
  mastery: string; // '0' = 新词, '1' = 模糊, '2' = 熟悉
  review_count: string;
  next_review: string;
  image_url?: string;
}

export interface AppSettings {
  apiUrl: string;
  apiKey: string;
}

export interface DraftWord {
  category: Category;
  es: string;
  zh: string;
  note: string;
  image_url?: string;
}
