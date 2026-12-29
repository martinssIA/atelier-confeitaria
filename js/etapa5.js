import {
  collection,
  doc,
  addDoc,
  setDoc,
  deleteDoc,
  updateDoc,
  onSnapshot,
  query,
  orderBy
} from "https://www.gstatic.com/firebasejs/10.14.1/firebase-firestore.js";

import { calcularFrete, gerarCSVFretes } from "./calc-etapa5.js";
import { calcularRotaAutomaticaORS } from "./ors-route.js";

const CONFIG_FRETE_PADRAO = {
  enderecoOrigem: "",
  orsApiKey: "",
  consumoKmPorLitro: 10,
  precoCombustivelPorLitro: 6.0,
  valorHoraEntrega: 24.0,
  margemLucroPct: 0
};

export function inicializarEtapa5({ db, getUsuarioAtual, getPedidos, moeda, escapeHtml, atualizarIcones }) {
  const colFretes = collection(db, "fretes");
  const docConfigFrete = doc(db, "config_frete", "padrao");

  let configFrete = { ...CONFIG_FRETE_PADRAO };
  let fretes = [];

  onSnapshot(docConfigFrete, (snap) => {
    if (snap.exists()) {
      configFrete = { ...CONFIG_FRETE_PADRAO, ...snap.data() };
      preencherCamposPadraoFrete();
      recalcularPreviewFrete();
    }
  });

  onSnapshot(query(colFretes, orderBy("criadoEm", "desc")), (snap) => {
    fretes = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
    renderizarHistoricoFretes();
  });

  function preencherCamposPadraoFrete() {
    const origemEl = document.getElementById("fr-origem");
    if (origemEl && !origemEl.value) origemEl.value = configFrete.enderecoOrigem || "";
    const consEl = document.getElementById("fr-consumo");
    if (consEl && !consEl.dataset.editado) consEl.value = configFrete.consumoKmPorLitro;
    const combEl = document.getElementById("fr-combustivel");
    if (combEl && !combEl.dataset.editado) combEl.value = configFrete.precoCombustivelPorLitro;
    const horaEl = document.getElementById("fr-valor-hora");
    if (horaEl && !horaEl.dataset.editado) horaEl.value = configFrete.valorHoraEntrega;
    const margEl = document.getElementById("fr-margem");
    if (margEl && !margEl.dataset.editado) margEl.value = configFrete.margemLucroPct;
  }

  function obterCalculoAtual() {
    return calcularFrete({
      distanciaKm: document.getElementById("fr-distancia").value || 0,
      tempoMinutos: document.getElementById("fr-tempo").value || 0,
      consumoKmPorLitro: document.getElementById("fr-consumo").value || 10,
      precoCombustivelPorLitro: document.getElementById("fr-combustivel").value || 0,
      valorHoraEntrega: document.getElementById("fr-valor-hora").value || 0,
      idaEVolta: document.getElementById("fr-ida-volta").checked,
      margemLucroPct: document.getElementById("fr-margem").value || 0
    });
  }

  function recalcularPreviewFrete() {
    const box = document.getElementById("fr-preview");
    if (!box) return;
    try {
      const calc = obterCalculoAtual();
      box.innerHTML = `
        <div>Percurso total: <strong>${calc.distanciaTotalKm} km</strong> • Tempo: <strong>${calc.tempoTotalMinutos} min</strong></div>
        <div>Combustível (${calc.litrosGastos.toFixed(2)} L): <strong>${moeda(calc.custoCombustivel)}</strong> | Tempo: <strong>${moeda(calc.custoTempo)}</strong></div>
        <div>Custo real do transporte: <strong>${moeda(calc.custoTotalTransporte)}</strong></div>
        <div>Margem (${calc.margemLucroPct}%): Lucro <strong>${moeda(calc.lucroFrete)}</strong> → <strong>Cobrar: ${moeda(calc.valorCobrado)}</strong></div>
      `;
    } catch (err) {
      box.textContent = err.message;
    }
  }

  document.getElementById("btn-calcular-rota-ors")?.addEventListener("click", async () => {
    const statusEl = document.getElementById("fr-rota-status");
    statusEl.textContent = "Calculando rota...";
    try {
      const rota = await calcularRotaAutomaticaORS({
        enderecoOrigem: document.getElementById("fr-origem").value,
        enderecoDestino: document.getElementById("fr-destino").value,
        apiKey: configFrete.orsApiKey
      });
      document.getElementById("fr-distancia").value = rota.distanciaIdaKm;
      document.getElementById("fr-tempo").value = rota.tempoIdaMin;
      statusEl.textContent = `Rota automática preenchida (somente ida: ${rota.distanciaIdaKm} km, ${rota.tempoIdaMin} min). Você pode editar se precisar.`;
      recalcularPreviewFrete();
    } catch (err) {
      statusEl.textContent = `${err.message}`;
    }
  });

  document.getElementById("fr-modo")?.addEventListener("change", (e) => {
    document.getElementById("wrap-fr-auto")?.classList.toggle("oculto", e.target.value !== "auto");
  });

  document.getElementById("btn-config-frete")?.addEventListener("click", () => {
    document.getElementById("cfg-fr-origem").value = configFrete.enderecoOrigem || "";
    document.getElementById("cfg-fr-ors-key").value = configFrete.orsApiKey || "";
    document.getElementById("cfg-fr-consumo").value = configFrete.consumoKmPorLitro;
    document.getElementById("cfg-fr-combustivel").value = configFrete.precoCombustivelPorLitro;
    document.getElementById("cfg-fr-hora").value = configFrete.valorHoraEntrega;
    document.getElementById("cfg-fr-margem").value = configFrete.margemLucroPct;
    document.getElementById("modal-config-frete").showModal();
  });

  document.getElementById("form-config-frete")?.addEventListener("submit", async (e) => {
    e.preventDefault();
    await setDoc(docConfigFrete, {
      enderecoOrigem: document.getElementById("cfg-fr-origem").value.trim(),
      orsApiKey: document.getElementById("cfg-fr-ors-key").value.trim(),
      consumoKmPorLitro: Number(document.getElementById("cfg-fr-consumo").value),
      precoCombustivelPorLitro: Number(document.getElementById("cfg-fr-combustivel").value),
      valorHoraEntrega: Number(document.getElementById("cfg-fr-hora").value),
      margemLucroPct: Number(document.getElementById("cfg-fr-margem").value),
      atualizadoEm: new Date().toISOString(),
      atualizadoPor: getUsuarioAtual().email
    });
    document.getElementById("modal-config-frete").close();
  });

  ["fr-distancia", "fr-tempo", "fr-consumo", "fr-combustivel", "fr-valor-hora", "fr-margem", "fr-ida-volta"].forEach((id) => {
    document.getElementById(id)?.addEventListener("input", (e) => {
      e.target.dataset.editado = "1";
      recalcularPreviewFrete();
    });
  });

  document.getElementById("form-frete")?.addEventListener("submit", async (e) => {
    e.preventDefault();
    const calc = obterCalculoAtual();
    const pedidoId = document.getElementById("fr-pedido-id").value;

    await addDoc(colFretes, {
      origem: document.getElementById("fr-origem").value.trim(),
      destino: document.getElementById("fr-destino").value.trim(),
      idaEVolta: document.getElementById("fr-ida-volta").checked,
      ...calc,
      pedidoId: pedidoId || null,
      criadoEm: new Date().toISOString(),
      criadoPor: getUsuarioAtual().email
    });

    if (pedidoId) {
      const ped = getPedidos().find((p) => p.id === pedidoId);
      if (ped) {
        const novoTotal = Math.round(((Number(ped.valorTotal) || 0) - (Number(ped.valorFrete) || 0) + calc.valorCobrado) * 100) / 100;
        await updateDoc(doc(db, "pedidos", pedidoId), {
          valorFrete: calc.valorCobrado,
          valorTotal: novoTotal,
          atualizadoEm: new Date().toISOString()
        });
      }
    }
    alert(`Frete salvo (${moeda(calc.valorCobrado)})!`);
  });

  function renderizarHistoricoFretes() {
    const selPed = document.getElementById("fr-pedido-id");
    if (selPed) {
      const valorAtual = selPed.value;
      selPed.innerHTML =
        `<option value="">Apenas simular / salvar cálculo</option>` +
        getPedidos()
          .filter((p) => p.status !== "cancelado")
          .map((p) => `<option value="${p.id}">${escapeHtml(p.clienteNome)} (${moeda(p.valorTotal)})</option>`)
          .join("");
      selPed.value = valorAtual;
    }

    const listaEl = document.getElementById("lista-fretes");
    if (!listaEl) return;
    listaEl.innerHTML = fretes
      .slice(0, 15)
      .map(
        (f) => `
        <article class="card">
          <div class="card-topo">
            <div>
              <div class="card-titulo">${escapeHtml(f.destino || "Entrega")}</div>
              <small class="subtitulo">${f.distanciaTotalKm} km • ${f.tempoTotalMinutos} min • Custo ${moeda(f.custoTotalTransporte)} • Margem ${f.margemLucroPct}%</small>
            </div>
            <span class="badge badge-ok">${moeda(f.valorCobrado)}</span>
          </div>
          <div class="card-acoes" style="margin-top:8px;">
            <button class="btn btn-perigo btn-sm" data-del-frete="${f.id}">Excluir</button>
          </div>
        </article>`
      )
      .join("");

    atualizarIcones?.();
  }

  document.getElementById("lista-fretes")?.addEventListener("click", async (e) => {
    const btn = e.target.closest("button[data-del-frete]");
    if (!btn || !confirm("Excluir este registro de frete?")) return;
    await deleteDoc(doc(db, "fretes", btn.dataset.delFrete));
  });

  preencherCamposPadraoFrete();
  recalcularPreviewFrete();

  return {
    recalcular: renderizarHistoricoFretes,
    getFretes: () => fretes,
    exportarCSVFretes: () => gerarCSVFretes(fretes)
  };
}
