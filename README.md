# Midnight Drift Club

**An underground street-racing dApp on the Sepolia testnet.** Claim NITRO, buy a car NFT, tune it, and race the underground for stakes. Every rule (prices, stats, cooldowns and race results) is enforced by the smart contracts, not the website.

> MG3012 Blockchain Technology for Business · Final Project · BSFT 5th Semester (Fall 2026) · Instructor: Dr. Usama Arshad

![Midnight Drift Club home page](screenshots/1_homePage.png)

---

## Team

| Name | Roll number |
| --- | --- |
| Noor Minallah | 24i-5579 |
| Ahmed Bilal | 24i-5675 |
| Shammas Cheema | 24i-5598 |

## Live links

| What | Link |
| --- | --- |
| Live dApp (GitHub Pages) | [mshammas93.github.io/Blockchain-SemesterProject-Ft5A](https://mshammas93.github.io/Blockchain-SemesterProject-Ft5A/) |
| Source code | [github.com/mshammas93/Blockchain-SemesterProject-Ft5A](https://github.com/mshammas93/Blockchain-SemesterProject-Ft5A) |
| NitroToken (NITRO) on Etherscan | [0xC223Ad0F3626dA716806D9b1112517369B57ae67](https://sepolia.etherscan.io/address/0xC223Ad0F3626dA716806D9b1112517369B57ae67#code) |
| StreetRides (RIDE) on Etherscan | [0xc2364a2035eaaE3e49C1DB7b7530320051A24C70](https://sepolia.etherscan.io/address/0xc2364a2035eaaE3e49C1DB7b7530320051A24C70#code) |

---

## Theme and story

Midnight Drift Club is a street-racing scene that only comes alive after dark. New racers fill their tank with **NITRO**, the scene's currency, buy their first ride from the dealership, tune it in the garage, and put NITRO on the line against underground rivals. The look is night city, wet asphalt and neon underglow: purple, cyan and green, with the Orbitron dashboard font. All car designs are original.

## Tokens

| Token | Standard | Symbol | Details |
| --- | --- | --- | --- |
| **Nitro** | ERC-20 | NITRO | 18 decimals. 10,000 minted to the deployer for testing. New NITRO is only minted by the game (daily claims, race prizes) or the owner. Burnable: spending NITRO burns it. |
| **Street Rides** | ERC-721 | RIDE | One NFT per car, with on-chain stats (speed, acceleration, handling, races, wins). Cars can be transferred like any NFT. |

## Features

- **Connect Wallet (MetaMask):** the page never auto-connects. Every time it opens, the user must click *Connect Wallet* and approve in MetaMask (`wallet_requestPermissions`). *Disconnect* revokes the permission (`wallet_revokePermissions`). The app switches to Sepolia automatically and handles account and network changes.
- **Fuel Station:** claim 200 NITRO every 24 hours, with a live countdown.
- **Unlock Garage:** standard ERC-20 `approve` so the game can charge NITRO.
- **Dealership:** buy one of three cars; each is minted to you as an NFT.
- **Garage:** see your cars and upgrade any stat by +5 for 50 NITRO (max 100).
- **Race Track:** wager 10–100 NITRO; the result is read from the contract's `RaceFinished` event and animated.
- **Send NITRO:** ERC-20 transfer to another wallet.
- **Owner Tools** (deployer only): change the claim cooldown and top up wallets.
- Friendly error messages, Etherscan links for every transaction, and a responsive layout for phones.

## Smart contract functions

| # | Function | Contract | What it does |
| --- | --- | --- | --- |
| 1 | `claimDailyNitro()` | StreetRides | Mints 200 NITRO to the caller once per cooldown (24 h) |
| 2 | `buyCar(uint8 model)` | StreetRides | Burns the price in NITRO and mints a car NFT with base stats |
| 3 | `upgradeCar(uint256 carId, uint8 stat)` | StreetRides | Burns 50 NITRO, +5 to speed (0), acceleration (1) or handling (2) |
| 4 | `streetRace(uint256 carId, uint256 wager)` | StreetRides | Burns the wager, rolls scores, mints 2× the wager on a win |
| 5 | `getGarage(address player)` | StreetRides | Lists the car IDs a player owns (view) |
| 6 | `getCarStats(uint256 carId)` | StreetRides | Returns a car's model and stats (view) |
| – | `getModel`, `claimCooldown`, `setClaimCooldown`, `totalCars` | StreetRides | Dealership data, cooldown reading, owner setting, number of cars |
| – | `setGarage`, `mint` | NitroToken | Owner connects the game contract; garage/owner mint |

## Game rules

| Car | Price | Speed | Accel | Handling | Total | Win chance |
| --- | --- | --- | --- | --- | --- | --- |
| Kuro S | 100 NITRO | 50 | 60 | 70 | 180 | 40% |
| Ronin RX | 250 NITRO | 65 | 70 | 60 | 195 | 47% |
| Neon Ghost | 400 NITRO | 80 | 75 | 65 | 220 | 60% |
| Tuned to 250 | – | – | – | – | 250 | 75% |
| Fully maxed | – | 100 | 100 | 100 | 300 | 94% |

**Race formula:** your score = speed + acceleration + handling + roll (0–99); rival score = 150 + roll (0–199). Ties go to the rival. Win = 2× your wager back; lose = the wager is burned. The win chances above were calculated exactly from this formula.

## Tech stack

- **Solidity 0.8.28** (optimizer on, 200 runs, EVM version `cancun`)
- **OpenZeppelin Contracts 5.6.1** (ERC20, ERC20Burnable, ERC721, Ownable, Strings, Base64)
- **Hardhat 2.30** + Hardhat Toolbox (Mocha, Chai, gas reporter, solidity-coverage)
- **Remix IDE** + **MetaMask** for deployment to **Sepolia** (chain ID 11155111)
- **HTML, CSS, JavaScript** + **ethers.js 6.17** (bundled in `frontend/lib/`)
- **Etherscan** for contract verification; **GitHub Pages** for hosting

## Project structure

```
midnight-drift-club/
├── index.html                redirects the GitHub Pages link to frontend/
├── contracts/
│   ├── NitroToken.sol        ERC-20 currency
│   └── StreetRides.sol       ERC-721 cars + game rules
├── frontend/
│   ├── index.html
│   ├── script.js             CONFIG (addresses) at the top
│   ├── style.css
│   └── lib/ethers-6.17.0.umd.min.js
├── test/
│   └── MidnightDrift.test.js 31 automated tests
├── hardhat.config.js
├── package.json
├── deployment.json           deployed addresses and settings
├── screenshots/
└── README.md
```

## How to run the dApp

1. Install the **MetaMask** extension, switch to **Sepolia**, and get Sepolia ETH from the Google Cloud Sepolia faucet.
2. Open the live link above, **or** clone this repo, open the folder in VS Code, right-click `frontend/index.html` and choose **Open with Live Server**.
3. Click **Connect Wallet** and approve in MetaMask.
4. Claim NITRO → Unlock Garage → buy a car → upgrade → race.

## How to run the tests

Requires Node.js (LTS).

```
npm install
npx hardhat test       # 31 tests + gas report
npx hardhat coverage   # coverage report
```

## Testing results

| Check | Result |
| --- | --- |
| Automated tests | **31 passing** (token rules, claims, buying, upgrades, races, views, NFT transfers) |
| Code coverage | **100%** statements, branches, functions and lines on both contracts |
| Contract size | StreetRides 8.6 KB, NitroToken 2.7 KB (limit 24 KB) |
| Deployment gas on Sepolia (Glamsterdam rules) | NitroToken 4.96 M, StreetRides 13.9 M (under the 16.7 M per-transaction cap) |
| Sepolia end-to-end | Full game loop tested on Sepolia with two wallets on 28 Nov 2026: connect, claim, approve, buy, upgrade, race, send, account switch, disconnect/reconnect |

**Automated tests (31 passing)**

![Tests, part 1](screenshots/2_tests_a.png)
![Tests, part 2](screenshots/2_tests_b.png)

**Coverage report (100%)**

![Coverage, part 1](screenshots/3_coverage_a.png)
![Coverage, part 2](screenshots/3_coverage_b.png)

## Deployment details

| Field | Value |
| --- | --- |
| Network | Sepolia (chain ID 11155111) |
| NitroToken | `0xC223Ad0F3626dA716806D9b1112517369B57ae67` |
| StreetRides | `0xc2364a2035eaaE3e49C1DB7b7530320051A24C70` |
| Owner / deployer | `0xe77796F15F9a9BE4477B88e62C932446C14F0156` |
| Compiler | 0.8.28, optimizer on (200 runs), EVM `cancun` |
| Deployed on | 27 Nov 2026 (gas used: NitroToken 4,957,891 · StreetRides 13,885,292) |

Deployment order: NitroToken → StreetRides(NitroToken address) → `NitroToken.setGarage(StreetRides address)`. Both contracts are verified on Etherscan.

## Security notes and limitations

- **Pseudo-randomness:** race rolls use `block.prevrandao`, the timestamp, the player, the car and a nonce. A validator could in theory influence this. That's acceptable for a free testnet game; a real-money version should use **Chainlink VRF**.
- **Owner powers:** the owner can mint NITRO and change the claim cooldown. This is useful for testing and demos, and would be removed or put behind governance in production.
- **Checks-effects-interactions:** state is updated before external calls, and the NFT is minted last.
- **Custom errors** (`NotYourRide`, `StatMaxed`, `NitroTankRefilling`…) instead of long revert strings keep the contract small; the website turns them into plain-English messages.
- **Gas-aware design:** after Sepolia's Glamsterdam upgrade (Oct 2026) made storing contract code far more expensive, StreetRides was slimmed down: the car catalogue lives in code instead of storage, and the on-chain NFT image was dropped. This took deployment from ~20.5 M to ~13.9 M gas.
- **No ETH is held** by either contract, so there is nothing to withdraw or steal.
- **No private keys** are stored in this repository; deployment is done through MetaMask.
- **Testnet only.** NITRO and RIDE have no real-world value.

## Screenshots

| Connect Wallet (MetaMask asks every time) | My Garage |
| --- | --- |
| ![Connect Wallet](screenshots/4_Connect.png) | ![My Garage](screenshots/5_Garage.png) |

**Street race result**

![Race result](screenshots/6_Race.png)

| Second player (Player 2) | |
| --- | --- |
| ![Player 2, view 1](screenshots/player2_a.png) | ![Player 2, view 2](screenshots/player2_b.png) |

**Verified contracts on Sepolia Etherscan**

![Etherscan, contract 1](screenshots/7_Etherscan_a.png)
![Etherscan, contract 2](screenshots/7_etherscan_b.png)

## Credits

- [OpenZeppelin Contracts](https://github.com/OpenZeppelin/openzeppelin-contracts) (MIT)
- [ethers.js](https://github.com/ethers-io/ethers.js) (MIT)
- Fonts: Orbitron and Rajdhani via Google Fonts (SIL Open Font License)
- Car artwork: original SVGs made for this project
