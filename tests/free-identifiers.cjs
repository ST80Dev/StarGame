/* Analisi statica condivisa dai test: trova i riferimenti a identificatori
   NON visibili nel punto d'uso ma dichiarati come nome locale altrove nello
   stesso file (variabile, parametro, funzione). È il pattern del bug del
   tradimento IA (diplomacy.js usava `civ`, parametro di altre funzioni, dove
   la variabile si chiamava `c`): a runtime è un ReferenceError.
   Un nome libero che non è dichiarato da nessuna parte nel file (window,
   ORION, Math, …) non viene segnalato: niente lista di globali da mantenere.
   Esclusi i `typeof x` (guardie volute). */
'use strict';

function bindingNames(pat, out) {
  if (!pat) return out;
  switch (pat.type) {
    case 'Identifier': out.push(pat.name); break;
    case 'ObjectPattern': pat.properties.forEach(p => bindingNames(p.type === 'RestElement' ? p.argument : p.value, out)); break;
    case 'ArrayPattern': pat.elements.forEach(e => bindingNames(e, out)); break;
    case 'AssignmentPattern': bindingNames(pat.left, out); break;
    case 'RestElement': bindingNames(pat.argument, out); break;
  }
  return out;
}

const isFn = n => n.type === 'FunctionDeclaration' || n.type === 'FunctionExpression' || n.type === 'ArrowFunctionExpression';

/* var + function dichiarate in un corpo di funzione (hoisting), senza
   scendere nelle funzioni annidate. Le function nei blocchi sono trattate
   come hoistate (sloppy mode): meno falsi positivi. */
function hoisted(body, out) {
  const visit = n => {
    if (!n || typeof n.type !== 'string') return;
    if (n.type === 'VariableDeclaration' && n.kind === 'var') n.declarations.forEach(d => bindingNames(d.id, out));
    if (n.type === 'FunctionDeclaration') { out.push(n.id.name); return; }
    if (isFn(n) || n.type === 'ClassDeclaration' || n.type === 'ClassExpression') return;
    for (const k of Object.keys(n)) {
      const v = n[k];
      if (Array.isArray(v)) v.forEach(visit);
      else if (v && typeof v.type === 'string') visit(v);
    }
  };
  visit(body);
  return out;
}

/* let/const/class dirette di un elenco di istruzioni (blocco). */
function lexical(stmts, out) {
  for (const st of stmts || []) {
    if (st.type === 'VariableDeclaration' && st.kind !== 'var') st.declarations.forEach(d => bindingNames(d.id, out));
    else if (st.type === 'ClassDeclaration' && st.id) out.push(st.id.name);
    else if (st.type === 'FunctionDeclaration') out.push(st.id.name);
  }
  return out;
}

function freeIdentifiers(ast) {
  const declaredAnywhere = new Set();
  const refs = [];
  const declare = (scope, names) => names.forEach(n => { scope.add(n); declaredAnywhere.add(n); });

  function expr(n, scopes) { walk(n, scopes, false); }
  function pattern(p, scopes) {
    /* Posizione di binding: gli Identifier non sono riferimenti, ma default
       e chiavi calcolate sì. */
    if (!p) return;
    if (p.type === 'Identifier') return;
    if (p.type === 'ObjectPattern') p.properties.forEach(pr => {
      if (pr.type === 'RestElement') return pattern(pr.argument, scopes);
      if (pr.computed) expr(pr.key, scopes);
      pattern(pr.value, scopes);
    });
    else if (p.type === 'ArrayPattern') p.elements.forEach(e => pattern(e, scopes));
    else if (p.type === 'AssignmentPattern') { pattern(p.left, scopes); expr(p.right, scopes); }
    else if (p.type === 'RestElement') pattern(p.argument, scopes);
    else expr(p, scopes);  // MemberExpression in for-in/of senza dichiarazione
  }

  function walk(n, scopes) {
    if (!n || typeof n.type !== 'string') return;
    switch (n.type) {
      case 'Identifier':
        if (!scopes.some(s => s.has(n.name))) refs.push({ name: n.name, pos: n.start });
        return;
      case 'Program': {
        const s = new Set();
        declare(s, hoisted({ type: 'X', body: n.body }, []));
        declare(s, lexical(n.body, []));
        n.body.forEach(c => walk(c, scopes.concat([s])));
        return;
      }
      case 'FunctionDeclaration': case 'FunctionExpression': case 'ArrowFunctionExpression': {
        const s = new Set();
        if (n.type === 'FunctionExpression' && n.id) declare(s, [n.id.name]);
        if (n.type === 'FunctionDeclaration') declaredAnywhere.add(n.id.name);
        const params = [];
        n.params.forEach(p => bindingNames(p, params));
        declare(s, params);
        if (n.type !== 'ArrowFunctionExpression') s.add('arguments');
        const sc = scopes.concat([s]);
        n.params.forEach(p => pattern(p, sc));
        if (n.body.type === 'BlockStatement') {
          declare(s, hoisted(n.body, []));
          declare(s, lexical(n.body.body, []));
          n.body.body.forEach(c => walk(c, sc));
        } else walk(n.body, sc);
        return;
      }
      case 'BlockStatement': case 'StaticBlock': {
        const s = new Set(); declare(s, lexical(n.body, []));
        n.body.forEach(c => walk(c, scopes.concat([s])));
        return;
      }
      case 'SwitchStatement': {
        walk(n.discriminant, scopes);
        const s = new Set();
        n.cases.forEach(c => declare(s, lexical(c.consequent, [])));
        const sc = scopes.concat([s]);
        n.cases.forEach(c => { if (c.test) walk(c.test, sc); c.consequent.forEach(st => walk(st, sc)); });
        return;
      }
      case 'ForStatement': case 'ForInStatement': case 'ForOfStatement': {
        const s = new Set();
        const head = n.type === 'ForStatement' ? n.init : n.left;
        if (head && head.type === 'VariableDeclaration' && head.kind !== 'var') head.declarations.forEach(d => declare(s, bindingNames(d.id, [])));
        const sc = scopes.concat([s]);
        if (n.type === 'ForStatement') { walk(n.init, sc); walk(n.test, sc); walk(n.update, sc); }
        else {
          if (head && head.type === 'VariableDeclaration') head.declarations.forEach(d => pattern(d.id, sc));
          else pattern(head, sc);
          walk(n.right, sc);
        }
        walk(n.body, sc);
        return;
      }
      case 'CatchClause': {
        const s = new Set(); declare(s, bindingNames(n.param, []));
        const sc = scopes.concat([s]);
        if (n.param) pattern(n.param, sc);
        walk(n.body, sc);
        return;
      }
      case 'ClassDeclaration': case 'ClassExpression': {
        const s = new Set(); if (n.id) declare(s, [n.id.name]);
        const sc = scopes.concat([s]);
        walk(n.superClass, sc); walk(n.body, sc);
        return;
      }
      case 'VariableDeclarator': pattern(n.id, scopes); walk(n.init, scopes); return;
      case 'MemberExpression': walk(n.object, scopes); if (n.computed) walk(n.property, scopes); return;
      case 'Property': case 'PropertyDefinition': case 'MethodDefinition':
        if (n.computed) walk(n.key, scopes);
        walk(n.value, scopes);
        return;
      case 'LabeledStatement': walk(n.body, scopes); return;
      case 'BreakStatement': case 'ContinueStatement': case 'MetaProperty': return;
      case 'UnaryExpression':
        if (n.operator === 'typeof' && n.argument.type === 'Identifier') return;
        walk(n.argument, scopes); return;
      case 'ImportDeclaration': case 'ExportNamedDeclaration': case 'ExportAllDeclaration':
        if (n.declaration) walk(n.declaration, scopes);
        return;
    }
    for (const k of Object.keys(n)) {
      const v = n[k];
      if (Array.isArray(v)) v.forEach(c => walk(c, scopes));
      else if (v && typeof v.type === 'string') walk(v, scopes);
    }
  }

  walk(ast, []);
  return refs.filter(r => declaredAnywhere.has(r.name));
}

module.exports = { freeIdentifiers };
