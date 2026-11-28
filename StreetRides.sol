// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {ERC721} from "@openzeppelin/contracts/token/ERC721/ERC721.sol";
import {Ownable} from "@openzeppelin/contracts/access/Ownable.sol";
import {NitroToken} from "./NitroToken.sol";

/// @title  StreetRides (RIDE)
/// @author Midnight Drift Club team
/// @notice Every car in Midnight Drift Club is an ERC-721 NFT with its own stats.
///         This contract also holds all the game rules: daily NITRO claims,
///         buying cars, upgrading them and street racing for NITRO.
/// @dev    Payments use NitroToken.burnFrom, so players must first approve this
///         contract to spend their NITRO. Prizes are minted through NitroToken.mint,
///         so NitroToken.setGarage(address(this)) must be called after deployment.
///         Kept deliberately compact (custom errors, catalogue in code, no on-chain
///         image) because deploying code on Sepolia became much more expensive after
///         the Glamsterdam upgrade.
contract StreetRides is ERC721, Ownable {
    // ---------------------------------------------------------------------
    // Types
    // ---------------------------------------------------------------------

    /// @dev A car model sold at the dealership.
    struct Model {
        string name;
        uint256 price;
        uint16 speed;
        uint16 accel;
        uint16 handling;
    }

    /// @dev One car (NFT) owned by a player.
    struct Car {
        uint8 model;
        uint16 speed;
        uint16 accel;
        uint16 handling;
        uint32 races;
        uint32 wins;
    }

    // ---------------------------------------------------------------------
    // Errors (shown in plain words by the website)
    // ---------------------------------------------------------------------

    error ZeroAddress();
    error NitroTankRefilling(uint256 readyAt);
    error UnknownModel();
    error NotYourRide();
    error BadStat();
    error StatMaxed();
    error WagerOutOfRange();
    error NoSuchCar();

    // ---------------------------------------------------------------------
    // Game settings
    // ---------------------------------------------------------------------

    uint256 public constant CLAIM_AMOUNT = 200 * 1e18; // 200 NITRO per claim
    uint256 public constant UPGRADE_COST = 50 * 1e18;  // 50 NITRO per upgrade
    uint16 public constant UPGRADE_STEP = 5;           // +5 per upgrade
    uint16 public constant MAX_STAT = 100;             // stat ceiling
    uint256 public constant MIN_WAGER = 10 * 1e18;     // 10 NITRO
    uint256 public constant MAX_WAGER = 100 * 1e18;    // 100 NITRO
    uint256 public constant RIVAL_BASE = 150;          // rival score = 150 + roll(0-199)
    uint8 public constant MODEL_COUNT = 3;
    uint256 public constant DEFAULT_COOLDOWN = 1 days;

    /// @notice The NITRO token used for every payment and prize.
    NitroToken public immutable nitro;

    /// @notice Number of cars minted so far. Car IDs run from 1 to totalCars.
    uint256 public totalCars;

    /// @notice Timestamp of each player's last claim (0 = never claimed).
    mapping(address => uint256) public lastClaim;

    mapping(uint256 => Car) private _cars;
    uint256 private _cooldownOverride; // 0 = use DEFAULT_COOLDOWN
    uint256 private _raceNonce;

    // ---------------------------------------------------------------------
    // Events
    // ---------------------------------------------------------------------

    event NitroClaimed(address indexed player, uint256 amount);
    event CarBought(address indexed player, uint256 indexed carId, uint8 model, uint256 price);
    event CarUpgraded(address indexed player, uint256 indexed carId, uint8 stat, uint16 newValue);
    event RaceFinished(
        address indexed player,
        uint256 indexed carId,
        uint256 wager,
        uint256 playerScore,
        uint256 rivalScore,
        bool won
    );
    event ClaimCooldownChanged(uint256 newCooldown);

    // ---------------------------------------------------------------------
    // Setup
    // ---------------------------------------------------------------------

    /// @param nitroAddress Address of the deployed NitroToken contract.
    constructor(address nitroAddress) ERC721("Street Rides", "RIDE") Ownable(msg.sender) {
        if (nitroAddress == address(0)) revert ZeroAddress();
        nitro = NitroToken(nitroAddress);
    }

    // ---------------------------------------------------------------------
    // Core game functions
    // ---------------------------------------------------------------------

    /// @notice (1) Claim 200 free NITRO. Can be done once per cooldown period.
    function claimDailyNitro() external {
        uint256 readyAt = lastClaim[msg.sender] + claimCooldown();
        if (lastClaim[msg.sender] != 0 && block.timestamp < readyAt) revert NitroTankRefilling(readyAt);

        lastClaim[msg.sender] = block.timestamp;
        nitro.mint(msg.sender, CLAIM_AMOUNT);

        emit NitroClaimed(msg.sender, CLAIM_AMOUNT);
    }

    /// @notice (2) Buy a new car from the dealership. Pays with NITRO.
    /// @dev    Caller must have approved this contract for at least the model price.
    /// @param  model 0 = Kuro S, 1 = Ronin RX, 2 = Neon Ghost.
    /// @return carId The ID of the newly minted car NFT.
    function buyCar(uint8 model) external returns (uint256 carId) {
        if (model >= MODEL_COUNT) revert UnknownModel();
        Model memory m = _model(model);

        // Effects first
        carId = ++totalCars;
        _cars[carId] = Car(model, m.speed, m.accel, m.handling, 0, 0);

        // Interactions last: take payment, then hand over the NFT
        nitro.burnFrom(msg.sender, m.price);
        _mint(msg.sender, carId);

        emit CarBought(msg.sender, carId, model, m.price);
    }

    /// @notice (3) Upgrade one stat of your car by +5 for 50 NITRO.
    /// @param  carId The car to upgrade (must be yours).
    /// @param  stat  0 = speed, 1 = acceleration, 2 = handling.
    function upgradeCar(uint256 carId, uint8 stat) external {
        if (_ownerOf(carId) != msg.sender) revert NotYourRide();
        if (stat > 2) revert BadStat();

        Car storage car = _cars[carId];
        uint16 newValue;
        if (stat == 0) {
            newValue = car.speed + UPGRADE_STEP;
            if (newValue > MAX_STAT) revert StatMaxed();
            car.speed = newValue;
        } else if (stat == 1) {
            newValue = car.accel + UPGRADE_STEP;
            if (newValue > MAX_STAT) revert StatMaxed();
            car.accel = newValue;
        } else {
            newValue = car.handling + UPGRADE_STEP;
            if (newValue > MAX_STAT) revert StatMaxed();
            car.handling = newValue;
        }

        nitro.burnFrom(msg.sender, UPGRADE_COST);

        emit CarUpgraded(msg.sender, carId, stat, newValue);
    }

    /// @notice (4) Race your car against an underground rival for a NITRO wager.
    ///         Win = you get 2x your wager back. Lose = the wager is burned.
    /// @dev    Your score = speed + accel + handling + roll(0-99).
    ///         Rival score = 150 + roll(0-199). Ties go to the rival.
    ///         Randomness comes from block data, so it is pseudo-random: fine for a
    ///         testnet game, but a real-money game should use Chainlink VRF.
    /// @param  carId The car to race (must be yours).
    /// @param  wager Amount of NITRO to bet, between 10 and 100 NITRO.
    /// @return won   True if you beat the rival.
    function streetRace(uint256 carId, uint256 wager) external returns (bool won) {
        if (_ownerOf(carId) != msg.sender) revert NotYourRide();
        if (wager < MIN_WAGER || wager > MAX_WAGER) revert WagerOutOfRange();

        Car storage car = _cars[carId];
        uint256 seed = uint256(
            keccak256(abi.encodePacked(block.prevrandao, block.timestamp, msg.sender, carId, _raceNonce++))
        );

        uint256 playerScore = uint256(car.speed) + car.accel + car.handling + (seed % 100);
        uint256 rivalScore = RIVAL_BASE + ((seed >> 128) % 200);
        won = playerScore > rivalScore;

        car.races += 1;
        if (won) car.wins += 1;

        nitro.burnFrom(msg.sender, wager);
        if (won) nitro.mint(msg.sender, wager * 2);

        emit RaceFinished(msg.sender, carId, wager, playerScore, rivalScore, won);
    }

    /// @notice (5) List every car ID a player currently owns.
    /// @param  player Wallet to look up.
    /// @return ids    Array of car IDs (empty if the player owns none).
    function getGarage(address player) external view returns (uint256[] memory ids) {
        uint256 count = balanceOf(player);
        ids = new uint256[](count);
        uint256 found;
        for (uint256 id = 1; id <= totalCars && found < count; id++) {
            if (_ownerOf(id) == player) {
                ids[found++] = id;
            }
        }
    }

    /// @notice (6) Read a car's model and current stats.
    /// @param  carId The car to look up.
    function getCarStats(uint256 carId)
        external
        view
        returns (
            string memory modelName,
            uint8 model,
            uint16 speed,
            uint16 accel,
            uint16 handling,
            uint32 races,
            uint32 wins
        )
    {
        if (_ownerOf(carId) == address(0)) revert NoSuchCar();
        Car memory c = _cars[carId];
        return (_model(c.model).name, c.model, c.speed, c.accel, c.handling, c.races, c.wins);
    }

    // ---------------------------------------------------------------------
    // Helpers and admin
    // ---------------------------------------------------------------------

    /// @notice Read a dealership model's name, price and base stats.
    /// @param  model 0 = Kuro S, 1 = Ronin RX, 2 = Neon Ghost.
    function getModel(uint8 model)
        external
        pure
        returns (string memory name, uint256 price, uint16 speed, uint16 accel, uint16 handling)
    {
        if (model >= MODEL_COUNT) revert UnknownModel();
        Model memory m = _model(model);
        return (m.name, m.price, m.speed, m.accel, m.handling);
    }

    /// @notice Seconds a player must wait between daily claims (24 h unless the owner changed it).
    function claimCooldown() public view returns (uint256) {
        return _cooldownOverride == 0 ? DEFAULT_COOLDOWN : _cooldownOverride;
    }

    /// @notice Owner only: change the claim cooldown (e.g. 120 s on demo day, 86400 normally).
    /// @param  newCooldown Cooldown in seconds (at least 1).
    function setClaimCooldown(uint256 newCooldown) external onlyOwner {
        _cooldownOverride = newCooldown == 0 ? 1 : newCooldown;
        emit ClaimCooldownChanged(claimCooldown());
    }

    /// @dev Dealership catalogue. Kept in code (not storage) so deployment stays cheap.
    function _model(uint8 model) private pure returns (Model memory) {
        if (model == 0) return Model("Kuro S", 100 * 1e18, 50, 60, 70);
        if (model == 1) return Model("Ronin RX", 250 * 1e18, 65, 70, 60);
        return Model("Neon Ghost", 400 * 1e18, 80, 75, 65);
    }
}
