// Chapter registry (index = chapter number, 0-based; see CHAPTERS in ../state.ts).
import type { ChapterFn } from '../runtime';
import { ch1 } from './ch1';
import { ch2 } from './ch2';
import { ch3 } from './ch3';
import { ch4 } from './ch4';
import { ch5 } from './ch5';
import { epilogue } from './epilogue';

export const CHAPTER_FNS: ChapterFn[] = [ch1, ch2, ch3, ch4, ch5, epilogue];
