import 'fake-indexeddb/auto'

// Évite d'imprimer toute la page dans le terminal quand un test échoue.
process.env.DEBUG_PRINT_LIMIT = '1500'

// jsdom n'implémente pas toute l'API <dialog>.
if (typeof HTMLDialogElement !== 'undefined' && !HTMLDialogElement.prototype.showModal) {
  HTMLDialogElement.prototype.showModal = function () {
    this.setAttribute('open', '')
  }
}
// Comme les navigateurs récents : un effet React qui renverrait cette promesse échoue ici aussi.
if (typeof window !== 'undefined') window.scrollTo = (() => Promise.resolve()) as unknown as typeof window.scrollTo
