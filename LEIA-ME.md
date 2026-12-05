# Kabel Vision — versão 8 (aplicativo instalável, tudo no próprio aparelho)

Aplicativo de inspeção visual com IA para fusíveis, relés, acessórios, poka-yoke e splice.
Funciona em celular, tablet, PC e óculos (navegador Chrome/Edge). **A análise da imagem roda dentro do aparelho**
e **todas as informações ficam salvas no aparelho** (receitas, fotos, registros, chamados, sinal 01/00). Nada é enviado para fora.

## Como usar (passo a passo)
1. No aparelho, abra o endereço do aplicativo no Chrome (ou Edge).
2. Aguarde carregar na primeira vez (baixa o motor de visão, cerca de 20 MB; depois funciona sem internet).
3. Toque em **Instalar aplicativo** (menu ⋮ do Chrome → "Instalar aplicativo" / "Adicionar à tela inicial").
4. Pronto: abre como app, em tela cheia, mesmo sem internet.

## Onde ficam os dados
- Tudo no **próprio aparelho** (memória do navegador/app). Cada aparelho tem a sua base.
- Em **Config** há: escolher uma **pasta** para gravar o arquivo de sinal **01/00** (`<MESA>.txt`) e os registros por categoria
  (Chrome/Edge no PC e Android), exportar registros e histórico do sinal em CSV, e exportar/importar receitas (.json) para levar de um aparelho a outro.

## Novidades da v8
- Motor de visão reescrito para rodar no aparelho (OpenCV, WebAssembly) — sem PC da mesa e sem instalar Python.
- Importar projeto do Emdep (Vt.xml + View + .hns), validação periódica estilo GVP, análise de risco (v7).

## Limites conhecidos
- Leitura de texto por OCR **ainda não está neste aparelho**: ROIs do tipo OCR ficam "não avaliáveis" (nunca aprovam). Use "Texto fixo por imagem" ou fusível.
- O Face ID e a leitura de QR funcionam offline (arquivos incluídos).
- Calibrar com fotos reais da linha (20–30 boas e 10 com defeito) antes de produção.
