'use strict';
/* Shared footer markup is in assets/shared/shell.html. Run node scripts/sync-shell.cjs
   after editing it. This script only sets the year; account links update in renderShell. */
function renderFooter(){
 for(const el of $$('[data-copyright-year]'))el.textContent=new Date().getFullYear();
}
