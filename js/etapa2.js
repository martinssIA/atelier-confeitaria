import {
  collection, doc, addDoc, setDoc, updateDoc, deleteDoc, onSnapshot, query, orderBy
} from "https://www.gstatic.com/firebasejs/10.14.1/firebase-firestore.js";

import {
  calcularCustoFixoPorKg,
  calcularPrecificacaoReceita,
  simularPorPrecoVendaManual,
  gerarCSVReceitas
} from "./calc-etapa2.js";

const CONFIG_PADRAO = {
  valorHoraMaoDeObra: 25,
  custoGasPorHora: 4,
  custoEnergiaPorHora: 1.8,
  custosFixosMensais: 1500,
  producaoMensalEstimadaKg: 100,
  taxaPadraoPct: 5,
  lucroPadraoPct: 30
};

export function inicializarEtapa2({ db, getUsuarioAtual, getIngredientes, moeda, escapeHtml, atualizarIcones }) {
  const colReceitas = collection(db, "receitas");
  const docConfigCustos = doc(db, "config_custos", "padrao");

  let configCustos = { ...CONFIG_PADRAO };
  let receitas = [];
  let itensFormReceita = [];
  let avulsosFormReceita = [];

  const getIngredientesMap = () => new Map(getIngredientes().map((i) => [i.id, i]));

  onSnapshot(docConfigCustos, (snap) => {
    if (snap.exists()) configCustos = { ...CONFIG_PADRAO, ...snap.data() };
    renderizarReceitas();
  });

  onSnapshot(query(colReceitas, orderBy("nome")), (snap) => {
    receitas = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
    renderizarReceitas();
  });

  function calcularReceitaComConfig(rec) {
    const fixoGlobal = calcularCustoFixoPorKg(configCustos);
    return calcularPrecificacaoReceita({
      itens: rec.itens || [],
      itensAvulsos: rec.itensAvulsos || [],
      ingredientesMap: getIngredientesMap(),
      rendimentoBrutoKg: rec.rendimentoBrutoKg || 1,
      perdaReceitaPct: rec.perdaReceitaPct || 0,
      tempoMaoDeObraMin: rec.tempoMaoDeObraMin || 0,
      valorHoraMaoDeObra: rec.valorHoraMaoDeObra ?? configCustos.valorHoraMaoDeObra,
      tempoGasMin: rec.tempoGasMin || 0,
      custoGasPorHora: configCustos.custoGasPorHora,
      custoGasManual: rec.custoGasManual ?? null,
      tempoEnergiaMin: rec.tempoEnergiaMin || 0,
      custoEnergiaPorHora: configCustos.custoEnergiaPorHora,
      custoEnergiaManual: rec.custoEnergiaManual ?? null,
      custoEmbalagemReceita: rec.custoEmbalagemReceita || 0,
      custoFixoPorKg: rec.custoFixoPorKgManual ?? fixoGlobal,
      taxaPct: rec.taxaPct ?? configCustos.taxaPadraoPct,
      lucroPct: rec.lucroPct ?? configCustos.lucroPadraoPct,
      ajusteLucroPct: rec.ajusteLucroPct || 0
    });
  }

  function renderizarReceitas() {
    const listaEl = document.getElementById("lista-receitas");
    const resumoEl = document.getElementById("resumo-custos-atelier");
    if (!listaEl || !resumoEl) return;

    const fixoKg = calcularCustoFixoPorKg(configCustos);
    resumoEl.innerHTML = `
      <div class="resumo-card"><strong>${moeda(fixoKg)}/kg</strong><span>Fixo (${moeda(configCustos.custosFixosMensais)}/${configCustos.producaoMensalEstimadaKg}kg)</span></div>
      <div class="resumo-card"><strong>${moeda(configCustos.valorHoraMaoDeObra)}/h</strong><span>Mão de obra</span></div>
      <div class="resumo-card"><strong>${receitas.length}</strong><span>Receitas</span></div>
    `;

    const termo = (document.getElementById("busca-receita")?.value || "").trim().toLowerCase();
    const filtradas = receitas.filter(
      (r) => !termo || r.nome.toLowerCase().includes(termo) || (r.categoria || "").toLowerCase().includes(termo)
    );

    if (filtradas.length === 0) {
      listaEl.innerHTML = `<div class="card"><p>Nenhuma receita cadastrada. Toque em <strong>+ Nova Receita</strong>.</p></div>`;
      return;
    }

    listaEl.innerHTML = filtradas
      .map((rec) => {
        const calc = calcularReceitaComConfig(rec);
        const temManual = rec.precoVendaManualPorKg > 0;
        const sim = temManual
          ? simularPorPrecoVendaManual({
              custoTotalProducaoPorKg: calc.porKg.custoTotalProducao,
              taxaPct: rec.taxaPct ?? configCustos.taxaPadraoPct,
              precoVendaManualPorKg: rec.precoVendaManualPorKg,
              rendimentoLiquidoKg: calc.rendimentoLiquidoKg
            })
          : null;

        return `
          <article class="card">
            <div class="card-topo">
              <div>
                <div class="card-titulo">${escapeHtml(rec.nome)}</div>
                <small class="subtitulo">${escapeHtml(rec.categoria || "Confeitaria")} • Rend. líquido: ${calc.rendimentoLiquidoKg.toFixed(2)} kg (perda ${rec.perdaReceitaPct || 0}%)</small>
              </div>
              <span class="badge ${sim?.abaixoDoCusto ? "badge-critico" : "badge-ok"}">
                ${temManual ? `${moeda(rec.precoVendaManualPorKg)}/kg` : `${moeda(calc.porKg.precoPix)}/kg PIX`}
              </span>
            </div>

            <div class="card-dados">
              <div>Custo produção: <strong>${moeda(calc.porKg.custoTotalProducao)}/kg</strong></div>
              <div>PIX (0% taxa): <strong>${moeda(calc.porKg.precoPix)}/kg</strong></div>
              <div>Cartão (${rec.taxaPct ?? configCustos.taxaPadraoPct}%): <strong>${moeda(calc.porKg.precoCartao)}/kg</strong></div>
              <div>${sim ? `Lucro manual: <strong>${sim.lucroRealPct.toFixed(1)}%</strong>` : `Mín. s/ prejuízo: <strong>${moeda(calc.porKg.precoMinimoSemPrejuizo)}/kg</strong>`}</div>
            </div>

            <div class="card-acoes">
              <button class="btn btn-primary btn-sm" data-acao-rec="editar" data-id="${rec.id}">Editar / Detalhes</button>
              <button class="btn btn-ghost btn-sm" data-acao-rec="duplicar" data-id="${rec.id}">Duplicar</button>
            </div>
          </article>
        `;
      })
      .join("");

    atualizarIcones?.();
  }

  document.getElementById("btn-config-custos")?.addEventListener("click", () => {
    document.getElementById("cfg-mao-obra").value = configCustos.valorHoraMaoDeObra;
    document.getElementById("cfg-gas").value = configCustos.custoGasPorHora;
    document.getElementById("cfg-energia").value = configCustos.custoEnergiaPorHora;
    document.getElementById("cfg-fixo-mensal").value = configCustos.custosFixosMensais;
    document.getElementById("cfg-prod-mensal").value = configCustos.producaoMensalEstimadaKg;
    document.getElementById("cfg-taxa").value = configCustos.taxaPadraoPct;
    document.getElementById("cfg-lucro").value = configCustos.lucroPadraoPct;
    document.getElementById("modal-config-custos").showModal();
  });

  document.getElementById("form-config-custos")?.addEventListener("submit", async (e) => {
    e.preventDefault();
    const novo = {
      valorHoraMaoDeObra: Number(document.getElementById("cfg-mao-obra").value),
      custoGasPorHora: Number(document.getElementById("cfg-gas").value),
      custoEnergiaPorHora: Number(document.getElementById("cfg-energia").value),
      custosFixosMensais: Number(document.getElementById("cfg-fixo-mensal").value),
      producaoMensalEstimadaKg: Number(document.getElementById("cfg-prod-mensal").value),
      taxaPadraoPct: Number(document.getElementById("cfg-taxa").value),
      lucroPadraoPct: Number(document.getElementById("cfg-lucro").value),
      atualizadoEm: new Date().toISOString(),
      atualizadoPor: getUsuarioAtual().email
    };
    calcularCustoFixoPorKg(novo);
    await setDoc(docConfigCustos, novo);
    document.getElementById("modal-config-custos").close();
  });

  function renderizarItensNoModal() {
    const map = getIngredientesMap();
    document.getElementById("rec-lista-itens").innerHTML = itensFormReceita
      .map((item, idx) => {
        const ing = map.get(item.ingredienteId);
        const sub = (Number(item.quantidade) || 0) * (ing ? Number(ing.custoEfetivoUnitario) : 0);
        return `
          <div class="hist-item" style="display:flex;justify-content:space-between;align-items:center;gap:8px;">
            <div>
              <strong>${escapeHtml(ing?.nome || item.nome)}</strong>
              <div>${item.quantidade} ${escapeHtml(ing?.unidadeBase || item.unidadeBase)} • ${moeda(sub)}</div>
            </div>
            <button type="button" class="btn btn-perigo btn-sm" data-rem-item="${idx}">Remover</button>
          </div>`;
      })
      .join("");

    document.getElementById("rec-lista-avulsos").innerHTML = avulsosFormReceita
      .map(
        (av, idx) => `
        <div class="hist-item" style="display:flex;justify-content:space-between;align-items:center;gap:8px;">
          <div><strong>${escapeHtml(av.nome)}</strong> (sem estoque) • ${moeda(av.valorTotal)}</div>
          <button type="button" class="btn btn-perigo btn-sm" data-rem-avulso="${idx}">Remover</button>
        </div>`
      )
      .join("");

    atualizarPreviewReceita();
  }

  function atualizarPreviewReceita() {
    const box = document.getElementById("rec-preview");
    try {
      const gasM = document.getElementById("rec-gas-manual").value;
      const eneM = document.getElementById("rec-energia-manual").value;
      const fixoM = document.getElementById("rec-fixo-manual").value;

      const calc = calcularPrecificacaoReceita({
        itens: itensFormReceita,
        itensAvulsos: avulsosFormReceita,
        ingredientesMap: getIngredientesMap(),
        rendimentoBrutoKg: document.getElementById("rec-rendimento").value || 1,
        perdaReceitaPct: document.getElementById("rec-perda").value || 0,
        tempoMaoDeObraMin: document.getElementById("rec-min-mo").value || 0,
        valorHoraMaoDeObra: configCustos.valorHoraMaoDeObra,
        tempoGasMin: document.getElementById("rec-min-gas").value || 0,
        custoGasPorHora: configCustos.custoGasPorHora,
        custoGasManual: gasM === "" ? null : Number(gasM),
        tempoEnergiaMin: document.getElementById("rec-min-ene").value || 0,
        custoEnergiaPorHora: configCustos.custoEnergiaPorHora,
        custoEnergiaManual: eneM === "" ? null : Number(eneM),
        custoEmbalagemReceita: document.getElementById("rec-embalagem").value || 0,
        custoFixoPorKg: fixoM === "" ? calcularCustoFixoPorKg(configCustos) : Number(fixoM),
        taxaPct: document.getElementById("rec-taxa").value || 0,
        lucroPct: document.getElementById("rec-lucro").value || 0,
        ajusteLucroPct: document.getElementById("rec-ajuste-lucro").value || 0
      });

      const precoManual = document.getElementById("rec-preco-manual").value;
      let linhaManual = "";
      if (precoManual !== "" && Number(precoManual) > 0) {
        const sim = simularPorPrecoVendaManual({
          custoTotalProducaoPorKg: calc.porKg.custoTotalProducao,
          taxaPct: document.getElementById("rec-taxa").value || 0,
          precoVendaManualPorKg: Number(precoManual),
          rendimentoLiquidoKg: calc.rendimentoLiquidoKg
        });
        linhaManual = `<hr/>Manual: <strong>${moeda(sim.precoVendaManualPorKg)}/kg</strong> → Lucro real (c/ taxa): <strong>${moeda(sim.lucroRealPorKg)}/kg (${sim.lucroRealPct.toFixed(1)}%)</strong>`;
      }

      box.innerHTML = `
        <div>Rendimento líquido: <strong>${calc.rendimentoLiquidoKg.toFixed(2)} kg</strong></div>
        <div>Custo total: <strong>${moeda(calc.porKg.custoTotalProducao)}/kg</strong> | Mínimo s/ prejuízo: <strong>${moeda(calc.porKg.precoMinimoSemPrejuizo)}/kg</strong></div>
        <div>PIX (0% taxa): <strong>${moeda(calc.porKg.precoPix)}/kg</strong> (Lucro: ${moeda(calc.porKg.lucroPix)}/kg)</div>
        <div>Cartão: <strong>${moeda(calc.porKg.precoCartao)}/kg</strong> (Lucro: ${moeda(calc.porKg.lucroCartao)}/kg)</div>
        ${linhaManual}
      `;
    } catch (err) {
      box.textContent = err.message;
    }
  }

  function preencherSelectIngredientes() {
    document.getElementById("rec-select-ing").innerHTML = getIngredientes()
      .map((i) => `<option value="${i.id}">${escapeHtml(i.nome)} (${i.unidadeBase})</option>`)
      .join("");
  }

  document.getElementById("btn-nova-receita")?.addEventListener("click", () => {
    document.getElementById("form-receita").reset();
    document.getElementById("rec-id").value = "";
    document.getElementById("titulo-modal-receita").textContent = "Nova Receita";
    document.getElementById("rec-taxa").value = configCustos.taxaPadraoPct;
    document.getElementById("rec-lucro").value = configCustos.lucroPadraoPct;
    document.getElementById("rec-ajuste-lucro").value = 0;
    document.getElementById("btn-excluir-receita").classList.add("oculto");
    itensFormReceita = [];
    avulsosFormReceita = [];
    preencherSelectIngredientes();
    renderizarItensNoModal();
    document.getElementById("modal-receita").showModal();
  });

  document.getElementById("btn-add-item-receita")?.addEventListener("click", () => {
    const id = document.getElementById("rec-select-ing").value;
    const qtd = Number(document.getElementById("rec-qtd-ing").value);
    const ing = getIngredientesMap().get(id);
    if (!ing || !qtd || qtd <= 0) return;

    itensFormReceita.push({
      ingredienteId: ing.id,
      nome: ing.nome,
      unidadeBase: ing.unidadeBase,
      quantidade: qtd,
      custoUnitarioSnapshot: ing.custoEfetivoUnitario
    });
    document.getElementById("rec-qtd-ing").value = "";
    renderizarItensNoModal();
  });

  document.getElementById("btn-add-avulso-receita")?.addEventListener("click", () => {
    const nome = document.getElementById("rec-avulso-nome").value.trim();
    const valor = Number(document.getElementById("rec-avulso-valor").value);
    if (!nome || !valor || valor <= 0) return;
    avulsosFormReceita.push({ nome, valorTotal: valor });
    document.getElementById("rec-avulso-nome").value = "";
    document.getElementById("rec-avulso-valor").value = "";
    renderizarItensNoModal();
  });

  document.getElementById("rec-lista-itens")?.addEventListener("click", (e) => {
    const btn = e.target.closest("button[data-rem-item]");
    if (!btn) return;
    itensFormReceita.splice(Number(btn.dataset.remItem), 1);
    renderizarItensNoModal();
  });

  document.getElementById("rec-lista-avulsos")?.addEventListener("click", (e) => {
    const btn = e.target.closest("button[data-rem-avulso]");
    if (!btn) return;
    avulsosFormReceita.splice(Number(btn.dataset.remAvulso), 1);
    renderizarItensNoModal();
  });

  [
    "rec-rendimento", "rec-perda", "rec-min-mo", "rec-min-gas", "rec-gas-manual",
    "rec-min-ene", "rec-energia-manual", "rec-embalagem", "rec-fixo-manual",
    "rec-taxa", "rec-lucro", "rec-ajuste-lucro", "rec-preco-manual"
  ].forEach((id) => document.getElementById(id)?.addEventListener("input", atualizarPreviewReceita));

  document.getElementById("form-receita")?.addEventListener("submit", async (e) => {
    e.preventDefault();
    const id = document.getElementById("rec-id").value;
    const gasM = document.getElementById("rec-gas-manual").value;
    const eneM = document.getElementById("rec-energia-manual").value;
    const fixoM = document.getElementById("rec-fixo-manual").value;
    const precoM = document.getElementById("rec-preco-manual").value;

    const payload = {
      nome: document.getElementById("rec-nome").value.trim(),
      categoria: document.getElementById("rec-categoria").value.trim(),
      itens: itensFormReceita,
      itensAvulsos: avulsosFormReceita,
      rendimentoBrutoKg: Number(document.getElementById("rec-rendimento").value),
      perdaReceitaPct: Number(document.getElementById("rec-perda").value || 0),
      tempoMaoDeObraMin: Number(document.getElementById("rec-min-mo").value || 0),
      tempoGasMin: Number(document.getElementById("rec-min-gas").value || 0),
      custoGasManual: gasM === "" ? null : Number(gasM),
      tempoEnergiaMin: Number(document.getElementById("rec-min-ene").value || 0),
      custoEnergiaManual: eneM === "" ? null : Number(eneM),
      custoEmbalagemReceita: Number(document.getElementById("rec-embalagem").value || 0),
      custoFixoPorKgManual: fixoM === "" ? null : Number(fixoM),
      taxaPct: Number(document.getElementById("rec-taxa").value || 0),
      lucroPct: Number(document.getElementById("rec-lucro").value || 0),
      ajusteLucroPct: Number(document.getElementById("rec-ajuste-lucro").value || 0),
      precoVendaManualPorKg: precoM === "" ? null : Number(precoM),
      atualizadoEm: new Date().toISOString(),
      atualizadoPor: getUsuarioAtual().email
    };

    if (id) await updateDoc(doc(db, "receitas", id), payload);
    else await addDoc(colReceitas, payload);
    document.getElementById("modal-receita").close();
  });

  document.getElementById("btn-excluir-receita")?.addEventListener("click", async () => {
    const id = document.getElementById("rec-id").value;
    if (!id || !confirm("Excluir esta receita?")) return;
    await deleteDoc(doc(db, "receitas", id));
    document.getElementById("modal-receita").close();
  });

  document.getElementById("lista-receitas")?.addEventListener("click", async (e) => {
    const btn = e.target.closest("button[data-acao-rec]");
    if (!btn) return;
    const rec = receitas.find((r) => r.id === btn.dataset.id);
    if (!rec) return;

    if (btn.dataset.acaoRec === "duplicar") {
      const { id, ...copia } = rec;
      await addDoc(colReceitas, { ...copia, nome: `${rec.nome} (Cópia)`, atualizadoEm: new Date().toISOString() });
      return;
    }

    document.getElementById("titulo-modal-receita").textContent = "Editar Receita";
    document.getElementById("rec-id").value = rec.id;
    document.getElementById("rec-nome").value = rec.nome;
    document.getElementById("rec-categoria").value = rec.categoria || "";
    document.getElementById("rec-rendimento").value = rec.rendimentoBrutoKg;
    document.getElementById("rec-perda").value = rec.perdaReceitaPct || 0;
    document.getElementById("rec-min-mo").value = rec.tempoMaoDeObraMin || 0;
    document.getElementById("rec-min-gas").value = rec.tempoGasMin || 0;
    document.getElementById("rec-gas-manual").value = rec.custoGasManual ?? "";
    document.getElementById("rec-min-ene").value = rec.tempoEnergiaMin || 0;
    document.getElementById("rec-energia-manual").value = rec.custoEnergiaManual ?? "";
    document.getElementById("rec-embalagem").value = rec.custoEmbalagemReceita || 0;
    document.getElementById("rec-fixo-manual").value = rec.custoFixoPorKgManual ?? "";
    document.getElementById("rec-taxa").value = rec.taxaPct ?? configCustos.taxaPadraoPct;
    document.getElementById("rec-lucro").value = rec.lucroPct ?? configCustos.lucroPadraoPct;
    document.getElementById("rec-ajuste-lucro").value = rec.ajusteLucroPct || 0;
    document.getElementById("rec-preco-manual").value = rec.precoVendaManualPorKg ?? "";
    document.getElementById("btn-excluir-receita").classList.remove("oculto");

    itensFormReceita = [...(rec.itens || [])];
    avulsosFormReceita = [...(rec.itensAvulsos || [])];
    preencherSelectIngredientes();
    renderizarItensNoModal();
    document.getElementById("modal-receita").showModal();
  });

  document.getElementById("busca-receita")?.addEventListener("input", renderizarReceitas);

  return {
    obterReceitasCalculadas: () => receitas.map((receita) => ({ receita, calc: calcularReceitaComConfig(receita) })),
    exportarCSVReceitas: () => gerarCSVReceitas(receitas.map((receita) => ({ receita, calc: calcularReceitaComConfig(receita) }))),
    recalcular: renderizarReceitas
  };
}
