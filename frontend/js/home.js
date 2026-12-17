// frontend/js/home.js
// Home page: draws the shared header/footer and turns on the friendly search dropdowns.

import { renderLayout } from './layout.js';
import { api } from './api.js';
import { enhanceCityPicker, enhanceServiceSuggest } from './search-widgets.js';

renderLayout();

enhanceCityPicker(document.querySelector('[data-cities]'));

// Service suggestions come from the real categories in the database
api('/api/categories').then((parents) => {
  enhanceServiceSuggest(document.querySelector('.search-input'), parents);
}).catch(() => { /* the search box still works as a plain text box */ });
