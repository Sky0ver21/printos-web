// Montar, Filmar e Pedidos moram no site do Cinema. Enquanto ele nao estiver publicado, o site publico
// nao mostra atalho quebrado; quando ele entrar no ar, os atalhos aparecem sozinhos.
(() => {
  if (!location.hostname.endsWith('github.io') && !window.TESTE_EMBREVE) return;
  const raiz = document.documentElement, st = document.createElement('style');
  st.textContent = '.sem-cinema :is([data-go=montar],[data-go=filmar],#qpedido,#qverped,.navF a[href*=printos-cinema],.so-cinema){display:none!important}.em-breve{display:none}.sem-cinema .em-breve{display:inline-block}.sem-cinema #video a[href*=printos-cinema]{display:none}';
  document.head.append(st); raiz.classList.add('sem-cinema');
  const marca = () => document.querySelectorAll('#menu .mcard').forEach(b => { if (b.querySelector('.lbl')?.textContent === 'Pedidos') b.classList.add('so-cinema'); });
  document.addEventListener('DOMContentLoaded', () => {
    marca(); new MutationObserver(marca).observe(document.body, {childList: true, subtree: true});
    document.querySelectorAll('#video a[href*=printos-cinema]').forEach(a => { const s = document.createElement('b'); s.className = 'em-breve'; s.textContent = 'Em breve'; a.after(s); });
  });
  fetch('../printos-cinema/', {method: 'HEAD', cache: 'no-store'}).then(r => { if (r.ok) raiz.classList.remove('sem-cinema'); }).catch(() => {});
})();
