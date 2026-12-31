// старый адрес карты → раздел «Карта фабрик» в приложении (читает app.js после входа)
try { sessionStorage.setItem("ula_go_tab", "fmap"); } catch (e) { /* откроется главный раздел */ }
location.replace("../" + location.search);
