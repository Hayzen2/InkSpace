import { reactive } from 'vue'
import type { LibraryView } from '../domain/library-view'

// Kept while the user visits other pages, until the page is reloaded.
export const libraryView = reactive<LibraryView & { list: boolean }>({
  filter: 'Recent',
  query: '',
  order: 'newest',
  list: false,
})
