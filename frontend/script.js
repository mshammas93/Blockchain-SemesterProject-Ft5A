/* =====================================================================
   Midnight Drift Club: frontend logic (ethers.js v6)
   ---------------------------------------------------------------------
   1. CONFIG          <- the ONLY part you edit after deploying
   2. ABIs            <- function signatures of the two contracts
   3. Wallet          <- connect (asks MetaMask EVERY time), disconnect, network
   4. Reads           <- balances, garage, claim timer
   5. Writes          <- claim, buy, upgrade, race, send, owner tools
   6. UI helpers      <- rendering, car art, toasts, error messages
   ===================================================================== */

/* ---------------------------------------------------------------------
   1. CONFIG: paste your deployed addresses here (from Remix / deployment.json)
   --------------------------------------------------------------------- */
const CONFIG = {
  NITRO_ADDRESS: "0xC223Ad0F3626dA716806D9b1112517369B57ae67",
  GARAGE_ADDRESS: "0xc2364a2035eaaE3e49C1DB7b7530320051A24C70",
  CHAIN_ID: 11155111n,          // Sepolia
  CHAIN_HEX: "0xaa36a7",        // 11155111 in hex
  CHAIN_NAME: "Sepolia",
  EXPLORER: "https://sepolia.etherscan.io",
};

/* ---------------------------------------------------------------------
   2. ABIs (human-readable). Must match the Solidity signatures exactly.
   --------------------------------------------------------------------- */
const SHARED_ERRORS = [
  "error ERC20InsufficientBalance(address sender, uint256 balance, uint256 needed)",
  "error ERC20InsufficientAllowance(address spender, uint256 allowance, uint256 needed)",
  "error ERC20InvalidReceiver(address receiver)",
  "error ERC721NonexistentToken(uint256 tokenId)",
  "error OwnableUnauthorizedAccount(address account)",
];

const NITRO_ABI = [
  "function balanceOf(address account) view returns (uint256)",
  "function allowance(address owner, address spender) view returns (uint256)",
  "function approve(address spender, uint256 amount) returns (bool)",
  "function transfer(address to, uint256 amount) returns (bool)",
  "function mint(address to, uint256 amount)",
  "function owner() view returns (address)",
  "event Transfer(address indexed from, address indexed to, uint256 value)",
  ...SHARED_ERRORS,
];

const GARAGE_ABI = [
  "function claimDailyNitro()",
  "function buyCar(uint8 model) returns (uint256 carId)",
  "function upgradeCar(uint256 carId, uint8 stat)",
  "function streetRace(uint256 carId, uint256 wager) returns (bool won)",
  "function getGarage(address player) view returns (uint256[] ids)",
  "function getCarStats(uint256 carId) view returns (string modelName, uint8 model, uint16 speed, uint16 accel, uint16 handling, uint32 races, uint32 wins)",
  "function getModel(uint8 model) pure returns (string name, uint256 price, uint16 speed, uint16 accel, uint16 handling)",
  "function lastClaim(address player) view returns (uint256)",
  "function claimCooldown() view returns (uint256)",
  "function setClaimCooldown(uint256 newCooldown)",
  "function owner() view returns (address)",
  "event NitroClaimed(address indexed player, uint256 amount)",
  "event CarBought(address indexed player, uint256 indexed carId, uint8 model, uint256 price)",
  "event CarUpgraded(address indexed player, uint256 indexed carId, uint8 stat, uint16 newValue)",
  "event RaceFinished(address indexed player, uint256 indexed carId, uint256 wager, uint256 playerScore, uint256 rivalScore, bool won)",
  "event ClaimCooldownChanged(uint256 newCooldown)",
  "error ZeroAddress()",
  "error NitroTankRefilling(uint256 readyAt)",
  "error UnknownModel()",
  "error NotYourRide()",
  "error BadStat()",
  "error StatMaxed()",
  "error WagerOutOfRange()",
  "error NoSuchCar()",
  ...SHARED_ERRORS,
];

/* ---------------------------------------------------------------------
   Game constants (mirror the contract) and app state
   --------------------------------------------------------------------- */
const N = (whole) => ethers.parseUnits(String(whole), 18);   // whole NITRO -> smallest unit
const UPGRADE_COST = N(50);
const UNLOCK_AMOUNT = N(1000);
const MAX_STAT = 100;
const STAT_NAMES = ["SPD", "ACC", "HND"];
const STAT_LABELS = ["Speed", "Acceleration", "Handling"];

// Shown before the wallet connects; replaced by on-chain values after connecting.
const MODEL_STYLE = [
  { glow: "#00E5FF", tagline: "Light and nimble. The classic first ride." },
  { glow: "#B026FF", tagline: "Sharp wedge, launches hard off the line." },
  { glow: "#39FF14", tagline: "Low, wide and fast. The scene's ghost." },
];
const DEFAULT_MODELS = [
  { id: 0, name: "Kuro S", price: N(100), speed: 50, accel: 60, handling: 70 },
  { id: 1, name: "Ronin RX", price: N(250), speed: 65, accel: 70, handling: 60 },
  { id: 2, name: "Neon Ghost", price: N(400), speed: 80, accel: 75, handling: 65 },
];

const state = {
  connected: false,
  chainOk: false,
  account: null,
  provider: null,
  signer: null,
  nitro: null,
  garage: null,
  isOwner: false,
  busy: false,
  models: DEFAULT_MODELS.map((m) => ({ ...m })),
  cars: [],
  nitroBalance: 0n,
  ethBalance: 0n,
  allowance: 0n,
  lastClaim: 0n,
  cooldown: 86400n,
  selectedCar: null,
  claimTimer: null,
  raceTimer: null,
};

const $ = (id) => document.getElementById(id);

/* =====================================================================
   3. WALLET
   ===================================================================== */

/**
 * Connect Wallet: ALWAYS opens MetaMask.
 * eth_requestAccounts would skip the pop-up for a site approved before, so we
 * ask for permissions again with wallet_requestPermissions. MetaMask then shows
 * its account-selection screen every time the button is clicked.
 */
async function connectWallet() {
  if (!window.ethereum) {
    window.open("https://metamask.io/download/", "_blank", "noopener");
    return;
  }
  if (!configIsValid()) {
    toast("error", "Contracts not set", "Paste both contract addresses into CONFIG at the top of script.js.");
    return;
  }

  setButtonBusy($("connectBtn"), true);
  try {
    await window.ethereum.request({
      method: "wallet_requestPermissions",
      params: [{ eth_accounts: {} }],
    });
    const accounts = await window.ethereum.request({ method: "eth_accounts" });
    if (!accounts || accounts.length === 0) throw { code: 4001 };

    await ensureSepolia();
    await startSession(accounts[0]);
    if (state.chainOk) toast("success", "Wallet connected", `Welcome to the club, ${shortAddr(state.account)}.`);
  } catch (err) {
    const code = err?.code ?? err?.info?.error?.code;
    if (code === 4001 || err?.code === "ACTION_REJECTED") {
      toast("info", "Connection cancelled", "You closed the MetaMask request. Click Connect Wallet to try again.");
    } else if (code === -32002) {
      toast("info", "MetaMask is waiting", "A request is already open. Click the MetaMask icon in your browser toolbar.");
    } else {
      const f = friendlyError(err);
      toast("error", "Could not connect", f.msg);
    }
  } finally {
    setButtonBusy($("connectBtn"), false);
  }
}

/** Disconnect: revoke this site's permission so the next Connect starts fresh. */
async function disconnectWallet(revoke = true) {
  if (revoke && window.ethereum) {
    try {
      await window.ethereum.request({
        method: "wallet_revokePermissions",
        params: [{ eth_accounts: {} }],
      });
    } catch (_) {
      /* Older wallets may not support revoking; the page still resets. */
    }
  }
  stopClaimTimer();
  stopRaceAnimation(false);
  Object.assign(state, {
    connected: false, chainOk: false, account: null, provider: null, signer: null,
    nitro: null, garage: null, isOwner: false, busy: false, cars: [],
    nitroBalance: 0n, ethBalance: 0n, allowance: 0n, lastClaim: 0n, selectedCar: null,
    models: DEFAULT_MODELS.map((m) => ({ ...m })),
  });
  $("raceResult").classList.add("hidden");
  renderAll();
}

/** Ask MetaMask to switch to Sepolia if it is on another network. */
async function ensureSepolia() {
  const chainId = await window.ethereum.request({ method: "eth_chainId" });
  if (chainId === CONFIG.CHAIN_HEX) return true;
  try {
    await window.ethereum.request({
      method: "wallet_switchEthereumChain",
      params: [{ chainId: CONFIG.CHAIN_HEX }],
    });
    return true;
  } catch (err) {
    if (err?.code === 4902) {
      await window.ethereum.request({
        method: "wallet_addEthereumChain",
        params: [{
          chainId: CONFIG.CHAIN_HEX,
          chainName: "Sepolia",
          nativeCurrency: { name: "Sepolia Ether", symbol: "SepoliaETH", decimals: 18 },
          rpcUrls: ["https://ethereum-sepolia-rpc.publicnode.com"],
          blockExplorerUrls: [CONFIG.EXPLORER],
        }],
      });
      return true;
    }
    toast("error", "Wrong network", "Please switch MetaMask to the Sepolia test network.");
    return false;
  }
}

/** Build provider, signer and contracts for the given account, then load everything. */
async function startSession(account) {
  state.provider = new ethers.BrowserProvider(window.ethereum);
  const network = await state.provider.getNetwork();
  state.connected = true;
  state.account = ethers.getAddress(account);
  state.chainOk = network.chainId === CONFIG.CHAIN_ID;

  if (!state.chainOk) {
    state.signer = state.nitro = state.garage = null;
    renderAll();
    return;
  }

  // Make sure the contracts really exist on Sepolia (catches wrong addresses in CONFIG).
  const [nitroCode, garageCode] = await Promise.all([
    state.provider.getCode(CONFIG.NITRO_ADDRESS),
    state.provider.getCode(CONFIG.GARAGE_ADDRESS),
  ]);
  if (nitroCode === "0x" || garageCode === "0x") {
    showBanner("No contract found at the CONFIG addresses on Sepolia. Check the addresses in script.js.");
    state.chainOk = false;
    renderAll();
    return;
  }
  hideBanner();

  state.signer = await state.provider.getSigner(state.account);
  state.nitro = new ethers.Contract(CONFIG.NITRO_ADDRESS, NITRO_ABI, state.signer);
  state.garage = new ethers.Contract(CONFIG.GARAGE_ADDRESS, GARAGE_ABI, state.signer);

  await loadModels();
  const owner = await state.garage.owner();
  state.isOwner = owner.toLowerCase() === state.account.toLowerCase();

  await refreshAll();
  startClaimTimer();
}

function listenToWallet() {
  if (!window.ethereum?.on) return;

  window.ethereum.on("accountsChanged", async (accounts) => {
    if (!state.connected) return;                 // never auto-connect
    if (!accounts || accounts.length === 0) {
      await disconnectWallet(false);
      toast("info", "Wallet disconnected", "MetaMask disconnected this site.");
      return;
    }
    await startSession(accounts[0]);
    toast("info", "Account switched", `Now playing as ${shortAddr(state.account)}.`);
  });

  window.ethereum.on("chainChanged", async () => {
    if (!state.connected) return;
    await startSession(state.account);
    if (state.chainOk) toast("success", "Back on Sepolia", "Network switched.");
  });
}

/* =====================================================================
   4. READS
   ===================================================================== */

async function loadModels() {
  const models = await Promise.all(
    [0, 1, 2].map(async (id) => {
      const m = await state.garage.getModel(id);
      return {
        id, name: m.name, price: m.price,
        speed: Number(m.speed), accel: Number(m.accel), handling: Number(m.handling),
      };
    })
  );
  state.models = models;
}

async function refreshAll() {
  if (!state.connected || !state.chainOk) { renderAll(); return; }
  const { nitro, garage, account, provider } = state;
  const garageAddr = CONFIG.GARAGE_ADDRESS;

  const [nitroBal, ethBal, allowance, lastClaim, cooldown, ids] = await Promise.all([
    nitro.balanceOf(account),
    provider.getBalance(account),
    nitro.allowance(account, garageAddr),
    garage.lastClaim(account),
    garage.claimCooldown(),
    garage.getGarage(account),
  ]);

  const cars = await Promise.all(
    ids.map(async (id) => {
      const s = await garage.getCarStats(id);
      return {
        id: Number(id), name: s.modelName, model: Number(s.model),
        speed: Number(s.speed), accel: Number(s.accel), handling: Number(s.handling),
        races: Number(s.races), wins: Number(s.wins),
      };
    })
  );

  Object.assign(state, {
    nitroBalance: nitroBal, ethBalance: ethBal, allowance,
    lastClaim, cooldown, cars,
  });
  if (!cars.some((c) => c.id === state.selectedCar)) {
    state.selectedCar = cars.length ? cars[cars.length - 1].id : null;
  }
  renderAll();
}

/* =====================================================================
   5. WRITES
   ===================================================================== */

/**
 * Every transaction goes through here:
 * disable buttons -> "confirm in MetaMask" -> "pending" + Etherscan link -> wait ->
 * success or a friendly error -> refresh everything -> re-enable buttons.
 */
async function runTx({ button, label, send, onReceipt }) {
  if (state.busy) {
    toast("info", "One at a time", "Finish the current transaction first.");
    return null;
  }
  state.busy = true;
  setButtonBusy(button, true);
  renderAll();

  const t = toast("pending", label, "Confirm in MetaMask…");
  try {
    const tx = await send();
    updateToast(t, "pending", label, "Pending on Sepolia…", txLink(tx.hash));
    const receipt = await tx.wait();
    if (!receipt || receipt.status !== 1) throw new Error("Transaction failed on-chain.");
    updateToast(t, "success", label, "Confirmed.", txLink(receipt.hash));
    if (onReceipt) await onReceipt(receipt);
    return receipt;
  } catch (err) {
    const f = friendlyError(err);
    updateToast(t, f.type, f.title, f.msg);
    return null;
  } finally {
    state.busy = false;
    setButtonBusy(button, false);
    try { await refreshAll(); } catch (_) { renderAll(); }
  }
}

/** Checks NITRO balance + allowance, approves first if needed, then sends the spend. */
async function spendNitro({ button, amount, label, send, onReceipt }) {
  if (!hasGas()) return null;
  if (state.nitroBalance < amount) {
    toast("error", "Not enough NITRO", `You have ${fmtNitro(state.nitroBalance)}, this needs ${fmtNitro(amount)}. Claim at the Fuel Station.`);
    return null;
  }
  const allowance = await state.nitro.allowance(state.account, CONFIG.GARAGE_ADDRESS);
  if (allowance < amount) {
    toast("info", "Step 1 of 2", "First, approve the garage to spend your NITRO.");
    const ok = await runTx({
      button, label: "Unlocking garage",
      send: () => state.nitro.approve(CONFIG.GARAGE_ADDRESS, amount > UNLOCK_AMOUNT ? amount : UNLOCK_AMOUNT),
    });
    if (!ok) return null;
    toast("info", "Step 2 of 2", `Now confirm: ${label}.`);
  }
  return runTx({ button, label, send, onReceipt });
}

async function claimNitro() {
  if (!hasGas()) return;
  await runTx({
    button: $("claimBtn"),
    label: "Claiming 200 NITRO",
    send: () => state.garage.claimDailyNitro(),
    onReceipt: () => {
      const tank = document.querySelector(".tank");
      tank.classList.remove("flame-burst");
      void tank.offsetWidth;
      tank.classList.add("flame-burst");
      toast("success", "Tank filled", "+200 NITRO added to your wallet.");
    },
  });
}

async function unlockGarage() {
  if (!hasGas()) return;
  await runTx({
    button: $("unlockBtn"),
    label: "Unlocking garage",
    send: () => state.nitro.approve(CONFIG.GARAGE_ADDRESS, UNLOCK_AMOUNT),
  });
}

async function buyCar(modelId, button) {
  const model = state.models[modelId];
  await spendNitro({
    button, amount: model.price, label: `Buying ${model.name}`,
    send: () => state.garage.buyCar(modelId),
    onReceipt: (receipt) => {
      const ev = findEvent(receipt, state.garage, "CarBought");
      if (ev) {
        state.selectedCar = Number(ev.args.carId);
        toast("success", "New ride!", `${model.name} #${ev.args.carId} is in your garage.`);
      }
    },
  });
}

async function upgradeCar(carId, stat, button) {
  await spendNitro({
    button, amount: UPGRADE_COST, label: `Tuning ${STAT_LABELS[stat]} on #${carId}`,
    send: () => state.garage.upgradeCar(carId, stat),
    onReceipt: (receipt) => {
      const ev = findEvent(receipt, state.garage, "CarUpgraded");
      if (ev) toast("success", "Tuned", `${STAT_LABELS[stat]} is now ${ev.args.newValue}.`);
    },
  });
}

async function startRace() {
  const carId = Number($("raceCar").value);
  const car = state.cars.find((c) => c.id === carId);
  if (!car) { toast("error", "No car selected", "Buy a car first, then pick it here."); return; }
  const wagerWhole = Number($("wager").value);
  const wager = N(wagerWhole);

  startRaceAnimation(car);
  const receipt = await spendNitro({
    button: $("raceBtn"), amount: wager, label: `Racing #${carId} for ${wagerWhole} NITRO`,
    send: () => state.garage.streetRace(carId, wager),
  });

  if (!receipt) { stopRaceAnimation(false); return; }
  const ev = findEvent(receipt, state.garage, "RaceFinished");
  if (!ev) { stopRaceAnimation(false); return; }
  finishRace(ev.args.won, Number(ev.args.playerScore), Number(ev.args.rivalScore), wagerWhole);
}

async function sendNitro(event) {
  event.preventDefault();
  const to = $("sendTo").value.trim();
  const amountText = $("sendAmount").value.trim();

  if (!ethers.isAddress(to)) { toast("error", "Bad address", "Enter a valid 0x… wallet address."); return; }
  if (to.toLowerCase() === state.account.toLowerCase()) { toast("error", "That's you", "Pick a different wallet to send to."); return; }
  let amount;
  try { amount = ethers.parseUnits(amountText || "0", 18); } catch { amount = 0n; }
  if (amount <= 0n) { toast("error", "Bad amount", "Enter an amount above 0."); return; }
  if (amount > state.nitroBalance) { toast("error", "Not enough NITRO", `You only have ${fmtNitro(state.nitroBalance)}.`); return; }
  if (!hasGas()) return;

  const receipt = await runTx({
    button: $("sendBtn"), label: `Sending ${fmtNitro(amount)} NITRO`,
    send: () => state.nitro.transfer(ethers.getAddress(to), amount),
  });
  if (receipt) {
    $("sendForm").reset();
    toast("success", "Sent", `${fmtNitro(amount)} NITRO sent to ${shortAddr(to)}.`);
  }
}

async function setCooldown(seconds, button) {
  await runTx({
    button, label: `Setting claim cooldown to ${fmtDuration(seconds)}`,
    send: () => state.garage.setClaimCooldown(seconds),
  });
}

async function ownerMint(event) {
  event.preventDefault();
  const to = $("mintTo").value.trim();
  if (!ethers.isAddress(to)) { toast("error", "Bad address", "Enter a valid 0x… wallet address."); return; }
  let amount;
  try { amount = ethers.parseUnits($("mintAmount").value || "0", 18); } catch { amount = 0n; }
  if (amount <= 0n) { toast("error", "Bad amount", "Enter an amount above 0."); return; }
  await runTx({
    button: $("mintBtn"), label: `Minting ${fmtNitro(amount)} NITRO`,
    send: () => state.nitro.mint(ethers.getAddress(to), amount),
  });
}

/* =====================================================================
   6. UI
   ===================================================================== */

function ready() { return state.connected && state.chainOk && !state.busy; }

function renderAll() {
  renderHeader();
  renderClaim();
  renderAllowance();
  renderDealer();
  renderGarage();
  renderRaceControls();
  renderSend();
  renderOwner();
}

function renderHeader() {
  const badge = $("networkBadge");
  const connected = state.connected;
  $("connectBtn").classList.toggle("hidden", connected);
  $("disconnectBtn").classList.toggle("hidden", !connected);
  $("walletInfo").classList.toggle("hidden", !(connected && state.chainOk));
  $("connectHint").classList.toggle("hidden", connected);

  badge.onclick = null;
  if (!connected) {
    badge.className = "badge badge-off";
    badge.textContent = "Not connected";
  } else if (!state.chainOk) {
    badge.className = "badge badge-bad";
    badge.textContent = "Wrong network: click to switch";
    badge.onclick = async () => { if (await ensureSepolia()) await startSession(state.account); };
  } else {
    badge.className = "badge badge-ok";
    badge.textContent = CONFIG.CHAIN_NAME;
  }

  if (connected && state.chainOk) {
    $("nitroBalance").textContent = fmtNitro(state.nitroBalance);
    $("ethBalance").textContent = fmtEth(state.ethBalance);
    $("accountLink").textContent = shortAddr(state.account);
    $("accountLink").href = `${CONFIG.EXPLORER}/address/${state.account}`;
  }
}

function renderClaim() {
  const btn = $("claimBtn");
  const status = $("claimStatus");
  const fill = $("tankFill");

  if (!state.connected || !state.chainOk) {
    btn.disabled = true;
    status.textContent = "Connect your wallet to claim.";
    fill.style.height = "0%";
    return;
  }
  const now = BigInt(Math.floor(Date.now() / 1000));
  const next = state.lastClaim + state.cooldown;
  const isReady = state.lastClaim === 0n || now >= next;

  btn.disabled = !isReady || state.busy;
  if (isReady) {
    status.textContent = "Tank full. Claim your NITRO.";
    fill.style.height = "100%";
  } else {
    const left = Number(next - now);
    const elapsed = Number(state.cooldown) - left;
    fill.style.height = `${Math.max(4, Math.min(100, (elapsed / Number(state.cooldown)) * 100))}%`;
    status.textContent = `Tank refilling: ${fmtCountdown(left)}`;
  }
}

function renderAllowance() {
  $("allowanceText").textContent = state.connected && state.chainOk ? fmtNitro(state.allowance) : "0";
  $("unlockBtn").disabled = !ready();
}

function renderDealer() {
  const grid = $("dealerGrid");
  grid.innerHTML = "";
  state.models.forEach((m) => {
    const style = MODEL_STYLE[m.id];
    const canAfford = state.nitroBalance >= m.price;
    const card = el("article", "car-card");
    card.style.setProperty("--glow", style.glow);
    card.innerHTML = `
      <div class="car-art">${carSVG(m.id, style.glow)}</div>
      <div class="car-title"><h3>${escapeHtml(m.name)}</h3><span class="price">${fmtNitro(m.price)} <small class="muted">NITRO</small></span></div>
      <p class="muted small" style="margin:0">${style.tagline}</p>
      ${statsHTML(m)}
      <div class="card-actions"></div>`;
    const btn = el("button", "btn btn-primary");
    btn.textContent = !state.connected ? "Connect to buy" : canAfford ? "Buy" : `Need ${fmtNitro(m.price)} NITRO`;
    btn.disabled = !ready() || !canAfford;
    btn.addEventListener("click", () => buyCar(m.id, btn));
    card.querySelector(".card-actions").appendChild(btn);
    grid.appendChild(card);
  });
}

function renderGarage() {
  const grid = $("garageGrid");
  grid.innerHTML = "";
  if (!state.connected || !state.chainOk) {
    grid.innerHTML = `<p class="empty">Connect your wallet to open your garage.</p>`;
    return;
  }
  if (state.cars.length === 0) {
    grid.innerHTML = `<p class="empty">No rides yet. Buy one at the dealership.</p>`;
    return;
  }
  const canPay = state.nitroBalance >= UPGRADE_COST;
  state.cars.forEach((c) => {
    const glow = MODEL_STYLE[c.model].glow;
    const card = el("article", "car-card");
    card.style.setProperty("--glow", glow);
    card.innerHTML = `
      <div class="car-art">${carSVG(c.model, glow)}</div>
      <div class="car-title"><h3>${escapeHtml(c.name)}</h3><span class="car-id">#${c.id}</span></div>
      ${statsHTML(c, true)}
      <p class="record">Races ${c.races} · Wins ${c.wins} · Total ${c.speed + c.accel + c.handling}</p>
      <div class="card-actions"></div>`;

    card.querySelectorAll("[data-stat]").forEach((b) => {
      const stat = Number(b.dataset.stat);
      const value = [c.speed, c.accel, c.handling][stat];
      b.disabled = !ready() || value >= MAX_STAT || !canPay;
      b.title = value >= MAX_STAT ? "Maxed" : `+5 ${STAT_LABELS[stat]} for 50 NITRO`;
      b.addEventListener("click", () => upgradeCar(c.id, stat, b));
    });

    const raceBtn = el("button", "btn btn-ghost");
    raceBtn.textContent = "Race this car";
    raceBtn.disabled = !ready();
    raceBtn.addEventListener("click", () => {
      state.selectedCar = c.id;
      renderRaceControls();
      $("race").scrollIntoView({ behavior: "smooth" });
    });
    card.querySelector(".card-actions").appendChild(raceBtn);
    grid.appendChild(card);
  });
}

function renderRaceControls() {
  const select = $("raceCar");
  select.innerHTML = "";
  if (!state.cars.length) {
    select.innerHTML = `<option value="">No cars yet</option>`;
  } else {
    state.cars.forEach((c) => {
      const opt = document.createElement("option");
      opt.value = c.id;
      opt.textContent = `#${c.id} ${c.name} (total ${c.speed + c.accel + c.handling})`;
      if (c.id === state.selectedCar) opt.selected = true;
      select.appendChild(opt);
    });
  }
  select.disabled = !ready() || !state.cars.length;
  $("raceBtn").disabled = !ready() || !state.cars.length;

  if (!state.raceTimer) {
    const car = state.cars.find((c) => c.id === state.selectedCar);
    const model = car ? car.model : 0;
    $("playerCar").style.setProperty("--glow", MODEL_STYLE[model].glow);
    $("playerCar").innerHTML = carSVG(model, MODEL_STYLE[model].glow);
  }
}

function renderSend() {
  $("sendBtn").disabled = !ready();
}

function renderOwner() {
  const show = state.connected && state.chainOk && state.isOwner;
  $("ownerPanel").classList.toggle("hidden", !show);
  if (!show) return;
  $("cooldownText").textContent = fmtDuration(Number(state.cooldown));
  ["cooldownDemoBtn", "cooldownNormalBtn", "mintBtn"].forEach((id) => ($(id).disabled = !ready()));
}

function statsHTML(car, withUpgrades = false) {
  const values = [car.speed, car.accel, car.handling];
  return `<div class="stats">${values.map((v, i) => `
    <div class="stat">
      <span class="stat-name">${STAT_NAMES[i]}</span>
      <span class="stat-bar"><span class="stat-fill" style="--w:${v}%"></span></span>
      <span class="stat-val">${v}</span>
      ${withUpgrades ? `<button class="btn btn-ghost btn-sm" data-stat="${i}">+5</button>` : "<span></span>"}
    </div>`).join("")}</div>`;
}

/* ---------- Race animation (the result always comes from the contract) ---------- */

function startRaceAnimation(car) {
  stopRaceAnimation(false);
  $("raceResult").classList.add("hidden");
  const player = $("playerCar");
  const rival = $("rivalCar");
  player.style.setProperty("--glow", MODEL_STYLE[car.model].glow);
  player.innerHTML = carSVG(car.model, MODEL_STYLE[car.model].glow);
  player.style.left = rival.style.left = "2%";
  player.classList.add("is-driving");
  rival.classList.add("is-driving");

  let p = 2, r = 2;
  state.raceTimer = setInterval(() => {
    p = Math.min(62, p + Math.random() * 4);
    r = Math.min(62, r + Math.random() * 4);
    player.style.left = `${p}%`;
    rival.style.left = `${r}%`;
  }, 450);
}

function stopRaceAnimation(keepPositions) {
  clearInterval(state.raceTimer);
  state.raceTimer = null;
  ["playerCar", "rivalCar"].forEach((id) => {
    $(id).classList.remove("is-driving");
    if (!keepPositions) $(id).style.left = "2%";
  });
}

function finishRace(won, playerScore, rivalScore, wager) {
  stopRaceAnimation(true);
  const winnerLeft = "calc(96% - 110px)";
  const loserLeft = "calc(78% - 110px)";
  $("playerCar").style.left = won ? winnerLeft : loserLeft;
  $("rivalCar").style.left = won ? loserLeft : winnerLeft;

  const box = $("raceResult");
  box.className = `race-result ${won ? "win" : "loss"}`;
  box.innerHTML = won
    ? `<h3>YOU SMOKED THEM!</h3><p>You ${playerScore} vs Rival ${rivalScore} · <strong>+${wager * 2} NITRO</strong> paid out (net +${wager})</p>`
    : `<h3>LEFT IN THE DUST</h3><p>You ${playerScore} vs Rival ${rivalScore} · <strong>${wager} NITRO</strong> burned. Tune up and try again.</p>`;
  toast(won ? "success" : "info", won ? "Race won" : "Race lost", `You ${playerScore} vs Rival ${rivalScore}.`);
}

/* ---------- Claim countdown ---------- */

function startClaimTimer() {
  stopClaimTimer();
  state.claimTimer = setInterval(renderClaim, 1000);
}
function stopClaimTimer() {
  clearInterval(state.claimTimer);
  state.claimTimer = null;
}

/* ---------- Car art (original SVGs; one silhouette per model) ---------- */

function carSVG(model, glow) {
  const bodies = [
    // Kuro S: compact hatch
    "M18 68 L26 52 L66 45 L92 28 L148 26 L176 44 L214 49 L222 68 Z",
    // Ronin RX: wedge coupe
    "M14 68 L20 56 L78 47 L108 32 L160 31 L194 47 L226 53 L228 68 Z",
    // Neon Ghost: low supercar
    "M10 68 L18 60 L68 53 L104 39 L152 36 L202 52 L232 57 L232 68 Z",
    // Rival
    "M14 68 L22 55 L80 46 L112 31 L158 31 L196 48 L226 53 L228 68 Z",
  ];
  const windows = [
    "M98 32 L144 30 L164 44 L84 46 Z",
    "M112 35 L156 34 L180 46 L96 47 Z",
    "M108 42 L148 39 L180 50 L92 52 Z",
    "M116 34 L154 34 L178 46 L100 47 Z",
  ];
  return `
  <svg viewBox="0 0 240 92" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
    <ellipse cx="120" cy="84" rx="104" ry="5" fill="${glow}" opacity="0.55"/>
    <path d="${bodies[model]}" fill="#141426" stroke="${glow}" stroke-width="2.5" stroke-linejoin="round"/>
    <path d="${windows[model]}" fill="${glow}" opacity="0.22"/>
    <line x1="40" y1="58" x2="200" y2="58" stroke="${glow}" stroke-width="1" opacity="0.5"/>
    <rect x="${model === 3 ? 210 : 208}" y="52" width="14" height="4" rx="2" fill="#E8E8F0"/>
    <circle cx="62" cy="70" r="13" fill="#0A0A12" stroke="${glow}" stroke-width="2.5"/>
    <circle cx="62" cy="70" r="4" fill="${glow}"/>
    <circle cx="182" cy="70" r="13" fill="#0A0A12" stroke="${glow}" stroke-width="2.5"/>
    <circle cx="182" cy="70" r="4" fill="${glow}"/>
  </svg>`;
}

/* ---------- Toasts ---------- */

function toast(type, title, msg, link) {
  const t = el("div", `toast toast-${type}`);
  fillToast(t, title, msg, link);
  const box = $("toasts");
  box.appendChild(t);
  // Keep the stack short: drop the oldest finished toasts beyond 4.
  const finished = [...box.children].filter((x) => !x.classList.contains("toast-pending"));
  while (box.children.length > 4 && finished.length) finished.shift().remove();
  if (type !== "pending") autoRemove(t);
  return t;
}
function updateToast(t, type, title, msg, link) {
  t.className = `toast toast-${type}`;
  fillToast(t, title, msg, link);
  if (type !== "pending") autoRemove(t);
}
function fillToast(t, title, msg, link) {
  t.innerHTML = `<strong>${escapeHtml(title)}</strong><p>${escapeHtml(msg)}</p>${
    link ? `<a href="${link}" target="_blank" rel="noopener">View on Etherscan ↗</a>` : ""}`;
}
function autoRemove(t) {
  clearTimeout(t._timer);
  t._timer = setTimeout(() => t.remove(), 7000);
}

/* ---------- Friendly error messages ---------- */

function friendlyError(err) {
  const code = err?.code;
  const innerCode = err?.info?.error?.code ?? err?.error?.code;
  if (code === "ACTION_REJECTED" || code === 4001 || innerCode === 4001) {
    return { type: "info", title: "Cancelled", msg: "You rejected the request in MetaMask." };
  }
  if (code === "INSUFFICIENT_FUNDS") {
    return { type: "error", title: "No gas", msg: "You need a little Sepolia ETH for gas. Use the Google Cloud Sepolia faucet." };
  }

  const known = [
    ["NitroTankRefilling", "Your tank is still refilling. Wait for the timer to hit zero."],
    ["NotYourRide", "That car isn't yours."],
    ["WagerOutOfRange", "Wager must be between 10 and 100 NITRO."],
    ["StatMaxed", "That stat is already at 100."],
    ["BadStat", "Unknown stat."],
    ["UnknownModel", "That car model doesn't exist."],
    ["NoSuchCar", "That car doesn't exist."],
    ["Only garage or owner can mint", "Only the contract owner can mint NITRO."],
    ["ERC20InsufficientBalance", "Not enough NITRO for that."],
    ["ERC20InsufficientAllowance", "The garage isn't approved for that amount. Click Unlock Garage."],
    ["ERC721NonexistentToken", "That car doesn't exist."],
    ["OwnableUnauthorizedAccount", "Only the contract owner can do that."],
  ];
  const text = [
    err?.reason, err?.revert?.name, ...(err?.revert?.args ?? []).map(String),
    err?.shortMessage, err?.message, err?.info?.error?.message, err?.error?.message,
  ].filter(Boolean).join(" | ");
  for (const [key, msg] of known) {
    if (text.includes(key)) return { type: "error", title: "Blocked by the contract", msg };
  }
  if (/insufficient funds/i.test(text)) {
    return { type: "error", title: "No gas", msg: "You need a little Sepolia ETH for gas." };
  }
  console.error(err);
  const short = err?.shortMessage || err?.message || "Something went wrong.";
  return { type: "error", title: "Transaction failed", msg: short.length > 160 ? short.slice(0, 157) + "…" : short };
}

/* ---------- Small helpers ---------- */

function hasGas() {
  if (state.ethBalance === 0n) {
    toast("error", "No gas", "This wallet has 0 Sepolia ETH. Get some from the Google Cloud Sepolia faucet.");
    return false;
  }
  return true;
}

function findEvent(receipt, contract, name) {
  const target = (contract.target || "").toLowerCase();
  for (const log of receipt.logs) {
    if (log.address.toLowerCase() !== target) continue;
    try {
      const parsed = contract.interface.parseLog(log);
      if (parsed && parsed.name === name) return parsed;
    } catch (_) { /* not one of ours */ }
  }
  return null;
}

function configIsValid() {
  return ethers.isAddress(CONFIG.NITRO_ADDRESS) && ethers.isAddress(CONFIG.GARAGE_ADDRESS);
}

function fmtNitro(value) {
  const n = Number(ethers.formatUnits(value, 18));
  return n.toLocaleString(undefined, { maximumFractionDigits: 2 });
}
function fmtEth(value) {
  const n = Number(ethers.formatEther(value));
  return n.toLocaleString(undefined, { maximumFractionDigits: 4 });
}
function fmtCountdown(seconds) {
  const h = Math.floor(seconds / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  const s = seconds % 60;
  return [h, m, s].map((x) => String(x).padStart(2, "0")).join(":");
}
function fmtDuration(seconds) {
  seconds = Number(seconds);
  if (seconds % 3600 === 0 && seconds >= 3600) return `${seconds / 3600} h`;
  if (seconds % 60 === 0 && seconds >= 60) return `${seconds / 60} min`;
  return `${seconds} s`;
}
function shortAddr(a) { return a ? `${a.slice(0, 6)}…${a.slice(-4)}` : ""; }
function txLink(hash) { return `${CONFIG.EXPLORER}/tx/${hash}`; }
function el(tag, className) { const e = document.createElement(tag); if (className) e.className = className; return e; }
function escapeHtml(s) {
  return String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
}
function setButtonBusy(button, busy) {
  if (!button) return;
  button.classList.toggle("is-busy", busy);
  button.disabled = busy; // renderAll() then applies the normal enabled/disabled rules
}
function showBanner(text) { const b = $("banner"); b.textContent = text; b.classList.remove("hidden"); }
function hideBanner() { $("banner").classList.add("hidden"); }

/* =====================================================================
   START: the page always opens DISCONNECTED (no auto-connect)
   ===================================================================== */

function init() {
  // Rival car on the track
  $("rivalCar").style.setProperty("--glow", "#FF2B5E");
  $("rivalCar").innerHTML = carSVG(3, "#FF2B5E");

  // Buttons and forms
  $("connectBtn").addEventListener("click", connectWallet);
  $("disconnectBtn").addEventListener("click", async () => {
    await disconnectWallet(true);
    toast("info", "Disconnected", "Click Connect Wallet to enter again. MetaMask will ask you to approve.");
  });
  $("claimBtn").addEventListener("click", claimNitro);
  $("unlockBtn").addEventListener("click", unlockGarage);
  $("raceBtn").addEventListener("click", startRace);
  $("raceCar").addEventListener("change", (e) => { state.selectedCar = Number(e.target.value); renderRaceControls(); });
  $("wager").addEventListener("input", (e) => ($("wagerValue").textContent = e.target.value));
  $("sendForm").addEventListener("submit", sendNitro);
  $("mintForm").addEventListener("submit", ownerMint);
  $("cooldownDemoBtn").addEventListener("click", (e) => setCooldown(120, e.currentTarget));
  $("cooldownNormalBtn").addEventListener("click", (e) => setCooldown(86400, e.currentTarget));

  // Environment checks
  if (location.protocol === "file:") {
    showBanner("Open this page with VS Code Live Server (or GitHub Pages). MetaMask does not work on file:// pages.");
  } else if (!window.ethereum) {
    showBanner("MetaMask not found. Install the MetaMask extension, then reload this page.");
    $("connectBtn").textContent = "Install MetaMask";
  } else if (!configIsValid()) {
    showBanner("Contract addresses are not set yet. Paste them into CONFIG at the top of frontend/script.js.");
  }

  if (configIsValid()) {
    $("contractLinks").innerHTML =
      `NITRO: <a href="${CONFIG.EXPLORER}/address/${CONFIG.NITRO_ADDRESS}" target="_blank" rel="noopener">${shortAddr(CONFIG.NITRO_ADDRESS)}</a> · ` +
      `Street Rides: <a href="${CONFIG.EXPLORER}/address/${CONFIG.GARAGE_ADDRESS}" target="_blank" rel="noopener">${shortAddr(CONFIG.GARAGE_ADDRESS)}</a>`;
  }

  listenToWallet();
  renderAll();
}

if (typeof ethers === "undefined") {
  document.addEventListener("DOMContentLoaded", () =>
    showBanner("ethers.js failed to load. Check that frontend/lib/ethers-6.17.0.umd.min.js exists."));
} else {
  init();
}
