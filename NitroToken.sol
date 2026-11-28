// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {ERC20} from "@openzeppelin/contracts/token/ERC20/ERC20.sol";
import {ERC20Burnable} from "@openzeppelin/contracts/token/ERC20/extensions/ERC20Burnable.sol";
import {Ownable} from "@openzeppelin/contracts/access/Ownable.sol";

/// @title  NitroToken (NITRO)
/// @author Midnight Drift Club team
/// @notice The street currency of Midnight Drift Club. Players earn it by claiming
///         daily and winning races, and spend it on cars and upgrades.
/// @dev    Only two addresses can create new NITRO: the StreetRides game contract
///         (the "garage") and the owner (for topping up demo wallets).
///         Spending works through the standard ERC-20 allowance + burnFrom pattern.
contract NitroToken is ERC20, ERC20Burnable, Ownable {
    /// @notice The game contract that is allowed to mint NITRO.
    address public garage;

    /// @notice Emitted when the owner connects the token to the game contract.
    event GarageSet(address indexed garage);

    /// @notice Deploys the token and gives the deployer 10,000 NITRO for testing.
    constructor() ERC20("Nitro", "NITRO") Ownable(msg.sender) {
        _mint(msg.sender, 10_000 * 10 ** decimals());
    }

    /// @notice Connect the token to the StreetRides game contract.
    /// @dev    Must be called once after both contracts are deployed,
    ///         otherwise claims and race prizes cannot be minted.
    /// @param  newGarage Address of the deployed StreetRides contract.
    function setGarage(address newGarage) external onlyOwner {
        require(newGarage != address(0), "Garage cannot be zero address");
        garage = newGarage;
        emit GarageSet(newGarage);
    }

    /// @notice Create new NITRO. Only the garage (game rules) or the owner may call this.
    /// @param  to     Wallet that receives the tokens.
    /// @param  amount Amount in the smallest unit (1 NITRO = 10^18).
    function mint(address to, uint256 amount) external {
        require(msg.sender == garage || msg.sender == owner(), "Only garage or owner can mint");
        _mint(to, amount);
    }
}
