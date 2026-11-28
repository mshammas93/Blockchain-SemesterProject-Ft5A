// Automated tests for Midnight Drift Club.
// Run with:  npx hardhat test
// Coverage:  npx hardhat coverage

const { expect } = require("chai");
const { ethers } = require("hardhat");
const { loadFixture, time } = require("@nomicfoundation/hardhat-network-helpers");

const N = (amount) => ethers.parseUnits(amount.toString(), 18); // whole NITRO -> smallest unit
const DAY = 24 * 60 * 60;

describe("Midnight Drift Club", function () {
  // Fresh deployment for every test: both contracts deployed and wired together.
  async function deployFixture() {
    const [owner, player, rival] = await ethers.getSigners();

    const nitro = await ethers.deployContract("NitroToken");
    const garage = await ethers.deployContract("StreetRides", [await nitro.getAddress()]);
    await nitro.setGarage(await garage.getAddress());

    const garageAddr = await garage.getAddress();
    return { nitro, garage, garageAddr, owner, player, rival };
  }

  // A player who has claimed once and approved the garage to spend their NITRO.
  async function playerReadyFixture() {
    const ctx = await deployFixture();
    const { nitro, garage, garageAddr, player } = ctx;
    await garage.connect(player).claimDailyNitro();
    await nitro.connect(player).approve(garageAddr, N(1000));
    return ctx;
  }

  // A player who owns car #1 (Kuro S) and has spare NITRO.
  async function playerWithCarFixture() {
    const ctx = await playerReadyFixture();
    const { nitro, garage, owner, player } = ctx;
    await garage.connect(player).buyCar(0);
    await nitro.connect(owner).mint(player.address, N(800)); // top-up for upgrades/races
    return ctx;
  }

  // ------------------------------------------------------------------
  describe("NitroToken", function () {
    it("has the right name, symbol and 10,000 NITRO for the owner", async function () {
      const { nitro, owner } = await loadFixture(deployFixture);
      expect(await nitro.name()).to.equal("Nitro");
      expect(await nitro.symbol()).to.equal("NITRO");
      expect(await nitro.balanceOf(owner.address)).to.equal(N(10000));
    });

    it("blocks a random wallet from minting", async function () {
      const { nitro, player } = await loadFixture(deployFixture);
      await expect(nitro.connect(player).mint(player.address, N(1)))
        .to.be.revertedWith("Only garage or owner can mint");
    });

    it("lets the owner mint (demo top-ups)", async function () {
      const { nitro, owner, player } = await loadFixture(deployFixture);
      await nitro.connect(owner).mint(player.address, N(50));
      expect(await nitro.balanceOf(player.address)).to.equal(N(50));
    });

    it("blocks a non-owner from calling setGarage", async function () {
      const { nitro, player } = await loadFixture(deployFixture);
      await expect(nitro.connect(player).setGarage(player.address))
        .to.be.revertedWithCustomError(nitro, "OwnableUnauthorizedAccount");
    });

    it("rejects the zero address as garage and emits GarageSet otherwise", async function () {
      const { nitro, garageAddr } = await loadFixture(deployFixture);
      await expect(nitro.setGarage(ethers.ZeroAddress)).to.be.revertedWith("Garage cannot be zero address");
      await expect(nitro.setGarage(garageAddr)).to.emit(nitro, "GarageSet").withArgs(garageAddr);
    });

    it("refuses to deploy StreetRides without a NITRO address", async function () {
      const factory = await ethers.getContractFactory("StreetRides");
      await expect(factory.deploy(ethers.ZeroAddress)).to.be.revertedWithCustomError(factory, "ZeroAddress");
    });

    it("supports normal transfers between players", async function () {
      const { nitro, owner, rival } = await loadFixture(deployFixture);
      await nitro.connect(owner).transfer(rival.address, N(25));
      expect(await nitro.balanceOf(rival.address)).to.equal(N(25));
    });
  });

  // ------------------------------------------------------------------
  describe("claimDailyNitro", function () {
    it("gives 200 NITRO on the first claim and emits NitroClaimed", async function () {
      const { nitro, garage, player } = await loadFixture(deployFixture);
      await expect(garage.connect(player).claimDailyNitro())
        .to.emit(garage, "NitroClaimed").withArgs(player.address, N(200));
      expect(await nitro.balanceOf(player.address)).to.equal(N(200));
    });

    it("refuses a second claim before the cooldown ends", async function () {
      const { garage, player } = await loadFixture(deployFixture);
      await garage.connect(player).claimDailyNitro();
      await expect(garage.connect(player).claimDailyNitro()).to.be.revertedWithCustomError(garage, "NitroTankRefilling");
    });

    it("allows another claim after 24 hours", async function () {
      const { nitro, garage, player } = await loadFixture(deployFixture);
      await garage.connect(player).claimDailyNitro();
      await time.increase(DAY);
      await garage.connect(player).claimDailyNitro();
      expect(await nitro.balanceOf(player.address)).to.equal(N(400));
    });

    it("lets only the owner shorten the cooldown (demo day)", async function () {
      const { garage, player } = await loadFixture(deployFixture);
      await expect(garage.connect(player).setClaimCooldown(60))
        .to.be.revertedWithCustomError(garage, "OwnableUnauthorizedAccount");
      expect(await garage.claimCooldown()).to.equal(BigInt(DAY));
      await expect(garage.setClaimCooldown(120)).to.emit(garage, "ClaimCooldownChanged").withArgs(120);
      expect(await garage.claimCooldown()).to.equal(120n);

      await garage.connect(player).claimDailyNitro();
      await time.increase(121);
      await expect(garage.connect(player).claimDailyNitro()).to.not.be.reverted;
    });

    it("treats a cooldown of 0 as 1 second (never disables the cooldown check)", async function () {
      const { garage } = await loadFixture(deployFixture);
      await garage.setClaimCooldown(0);
      expect(await garage.claimCooldown()).to.equal(1n);
    });
  });

  // ------------------------------------------------------------------
  describe("buyCar", function () {
    it("charges 100 NITRO and mints Kuro S #1 with base stats", async function () {
      const { nitro, garage, player } = await loadFixture(playerReadyFixture);
      await expect(garage.connect(player).buyCar(0))
        .to.emit(garage, "CarBought").withArgs(player.address, 1, 0, N(100));

      expect(await nitro.balanceOf(player.address)).to.equal(N(100));
      expect(await garage.ownerOf(1)).to.equal(player.address);

      const s = await garage.getCarStats(1);
      expect(s.modelName).to.equal("Kuro S");
      expect([s.speed, s.accel, s.handling]).to.deep.equal([50n, 60n, 70n]);
    });

    it("fails without an approval", async function () {
      const { garage, player } = await loadFixture(deployFixture);
      await garage.connect(player).claimDailyNitro();
      await expect(garage.connect(player).buyCar(0)).to.be.reverted; // ERC20InsufficientAllowance
    });

    it("fails if the player cannot afford the car", async function () {
      const { garage, player } = await loadFixture(playerReadyFixture);
      await expect(garage.connect(player).buyCar(2)).to.be.reverted; // 400 NITRO > 200 balance
    });

    it("rejects an unknown model", async function () {
      const { garage, player } = await loadFixture(playerReadyFixture);
      await expect(garage.connect(player).buyCar(3)).to.be.revertedWithCustomError(garage, "UnknownModel");
    });

    it("exposes the dealership models with prices and stats", async function () {
      const { garage } = await loadFixture(deployFixture);
      const ghost = await garage.getModel(2);
      expect(ghost.name).to.equal("Neon Ghost");
      expect(ghost.price).to.equal(N(400));
      await expect(garage.getModel(3)).to.be.revertedWithCustomError(garage, "UnknownModel");
    });
  });

  // ------------------------------------------------------------------
  describe("upgradeCar", function () {
    it("charges 50 NITRO and adds +5 to speed", async function () {
      const { nitro, garage, player } = await loadFixture(playerWithCarFixture);
      const before = await nitro.balanceOf(player.address);
      await expect(garage.connect(player).upgradeCar(1, 0))
        .to.emit(garage, "CarUpgraded").withArgs(player.address, 1, 0, 55);
      expect(await nitro.balanceOf(player.address)).to.equal(before - N(50));
      expect((await garage.getCarStats(1)).speed).to.equal(55n);
    });

    it("upgrades acceleration and handling too", async function () {
      const { garage, player } = await loadFixture(playerWithCarFixture);
      await garage.connect(player).upgradeCar(1, 1);
      await garage.connect(player).upgradeCar(1, 2);
      const s = await garage.getCarStats(1);
      expect([s.accel, s.handling]).to.deep.equal([65n, 75n]);
    });

    it("blocks upgrading someone else's car", async function () {
      const { garage, rival } = await loadFixture(playerWithCarFixture);
      await expect(garage.connect(rival).upgradeCar(1, 0)).to.be.revertedWithCustomError(garage, "NotYourRide");
    });

    it("rejects a stat number other than 0, 1 or 2", async function () {
      const { garage, player } = await loadFixture(playerWithCarFixture);
      await expect(garage.connect(player).upgradeCar(1, 3)).to.be.revertedWithCustomError(garage, "BadStat");
    });

    it("stops at 100 for every stat", async function () {
      const { nitro, garage, owner, player } = await loadFixture(playerWithCarFixture);
      await nitro.connect(owner).mint(player.address, N(5000));
      await nitro.connect(player).approve(await garage.getAddress(), N(5000));

      for (let i = 0; i < 10; i++) await garage.connect(player).upgradeCar(1, 0); // speed 50 -> 100
      for (let i = 0; i < 8; i++) await garage.connect(player).upgradeCar(1, 1);  // accel 60 -> 100
      for (let i = 0; i < 6; i++) await garage.connect(player).upgradeCar(1, 2);  // handling 70 -> 100

      for (const stat of [0, 1, 2]) {
        await expect(garage.connect(player).upgradeCar(1, stat)).to.be.revertedWithCustomError(garage, "StatMaxed");
      }
    });
  });

  // ------------------------------------------------------------------
  describe("streetRace", function () {
    it("burns the wager on a loss or pays 2x on a win, and records the race", async function () {
      const { nitro, garage, player } = await loadFixture(playerWithCarFixture);
      const before = await nitro.balanceOf(player.address);

      const tx = await garage.connect(player).streetRace(1, N(50));
      const receipt = await tx.wait();
      const event = receipt.logs
        .map((log) => { try { return garage.interface.parseLog(log); } catch { return null; } })
        .find((e) => e && e.name === "RaceFinished");

      expect(event).to.not.equal(undefined);
      const { won, playerScore, rivalScore } = event.args;
      expect(won).to.equal(playerScore > rivalScore);

      const after = await nitro.balanceOf(player.address);
      expect(after).to.equal(won ? before + N(50) : before - N(50));

      const s = await garage.getCarStats(1);
      expect(s.races).to.equal(1n);
      expect(s.wins).to.equal(won ? 1n : 0n);
    });

    it("keeps scores inside the formula's range", async function () {
      const { garage, player } = await loadFixture(playerWithCarFixture);
      for (let i = 0; i < 10; i++) {
        const receipt = await (await garage.connect(player).streetRace(1, N(10))).wait();
        const e = receipt.logs.map((l) => { try { return garage.interface.parseLog(l); } catch { return null; } })
          .find((x) => x && x.name === "RaceFinished");
        expect(e.args.playerScore).to.be.within(180n, 279n); // 180 base + roll 0-99
        expect(e.args.rivalScore).to.be.within(150n, 349n);  // 150 + roll 0-199
      }
    });

    it("rejects wagers below 10 or above 100 NITRO", async function () {
      const { garage, player } = await loadFixture(playerWithCarFixture);
      await expect(garage.connect(player).streetRace(1, N(5))).to.be.revertedWithCustomError(garage, "WagerOutOfRange");
      await expect(garage.connect(player).streetRace(1, N(500))).to.be.revertedWithCustomError(garage, "WagerOutOfRange");
    });

    it("blocks racing someone else's car", async function () {
      const { garage, rival } = await loadFixture(playerWithCarFixture);
      await expect(garage.connect(rival).streetRace(1, N(10))).to.be.revertedWithCustomError(garage, "NotYourRide");
    });

    it("a fully maxed car wins about 94% of races (formula sanity check)", async function () {
      this.timeout(300000);
      const { nitro, garage, owner, player } = await loadFixture(playerWithCarFixture);
      await nitro.connect(owner).mint(player.address, N(50000));
      await nitro.connect(player).approve(await garage.getAddress(), N(50000));
      for (let i = 0; i < 10; i++) await garage.connect(player).upgradeCar(1, 0);
      for (let i = 0; i < 8; i++) await garage.connect(player).upgradeCar(1, 1);
      for (let i = 0; i < 6; i++) await garage.connect(player).upgradeCar(1, 2);

      const RACES = 200;
      for (let i = 0; i < RACES; i++) await garage.connect(player).streetRace(1, N(10));
      const s = await garage.getCarStats(1);
      const winRate = Number(s.wins) / RACES;
      expect(winRate).to.be.within(0.85, 0.99);
    });
  });

  // ------------------------------------------------------------------
  describe("views and NFT metadata", function () {
    it("getGarage lists only cars the player still owns", async function () {
      const { garage, player, rival } = await loadFixture(playerWithCarFixture);
      await garage.connect(player).buyCar(0); // car #2
      expect(await garage.getGarage(player.address)).to.deep.equal([1n, 2n]);

      await garage.connect(player).transferFrom(player.address, rival.address, 1);
      expect(await garage.getGarage(player.address)).to.deep.equal([2n]);
      expect(await garage.getGarage(rival.address)).to.deep.equal([1n]);
    });

    it("getCarStats rejects a car that does not exist", async function () {
      const { garage } = await loadFixture(deployFixture);
      await expect(garage.getCarStats(99)).to.be.revertedWithCustomError(garage, "NoSuchCar");
    });

    it("cars are real ERC-721 NFTs that can be transferred", async function () {
      const { garage, player, rival } = await loadFixture(playerWithCarFixture);
      expect(await garage.name()).to.equal("Street Rides");
      expect(await garage.symbol()).to.equal("RIDE");
      expect(await garage.balanceOf(player.address)).to.equal(1n);
      await garage.connect(player).transferFrom(player.address, rival.address, 1);
      expect(await garage.ownerOf(1)).to.equal(rival.address);
      expect(await garage.totalCars()).to.equal(1n);
    });

    it("every model in the catalogue has the right name and price", async function () {
      const { garage } = await loadFixture(deployFixture);
      const expected = [["Kuro S", 100], ["Ronin RX", 250], ["Neon Ghost", 400]];
      for (let i = 0; i < 3; i++) {
        const m = await garage.getModel(i);
        expect(m.name).to.equal(expected[i][0]);
        expect(m.price).to.equal(N(expected[i][1]));
      }
    });
  });
});
