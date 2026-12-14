import type { AppState, Month, MonthNav } from '../core/index';

// Čo práve ukazuje obrazovka. Počíta sa nanovo pri každom vykreslení.
export interface Screen {
  readonly state: AppState;
  readonly viewed: Month;
  readonly current: Month;
  readonly nav: MonthNav;
}
