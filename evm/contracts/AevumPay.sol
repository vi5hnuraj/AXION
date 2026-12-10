// SPDX-License-Identifier: MIT
pragma solidity ^0.8.28;

import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import {EIP712} from "@openzeppelin/contracts/utils/cryptography/EIP712.sol";
import {ECDSA} from "@openzeppelin/contracts/utils/cryptography/ECDSA.sol";

/// @title AevumPay
/// @notice Stablecoin checkout for AI agents on QDay Aevum, in tUSD8.
/// The seller signs an EIP-712 invoice. The agent pays that exact invoice once.
/// The contract holds the money until the seller delivers, then settles to the
/// treasury or refunds the agent. The seller can cap and revoke each agent.
contract AevumPay is EIP712 {
    using SafeERC20 for IERC20;

    enum State {
        None,
        Paid,
        Settled,
        Refunded
    }

    struct Order {
        address agent;
        uint96 amount;
        uint40 paidAt;
        State state;
    }

    /// @dev Per-agent spend policy. `perOrder` and `daily` are tUSD8 base units.
    struct Limit {
        uint96 perOrder;
        uint96 daily;
        uint96 spentToday;
        uint40 windowStart;
        bool active;
    }

    /// @dev Same EIP-712 type the SDK and server sign, so one signature works on both sides.
    bytes32 public constant QUOTE_TYPEHASH =
        keccak256("Quote(bytes32 orderId,address payer,uint256 amount,uint256 expiry)");
    uint256 public constant AGENT_REFUND_DELAY = 30 minutes;
    uint256 public constant DAY = 24 hours;

    IERC20 public immutable usdc;
    address public immutable treasury;
    address public operator;

    mapping(bytes32 invoiceId => Order) public orders;
    mapping(address agent => Limit) public limits;

    event Paid(bytes32 indexed invoiceId, address indexed agent, uint256 amount);
    event Settled(bytes32 indexed invoiceId, uint256 amount);
    event Refunded(bytes32 indexed invoiceId, address indexed agent, uint256 amount, bool byAgent);
    event AgentLimitSet(address indexed agent, uint96 perOrder, uint96 daily);
    event AgentRevoked(address indexed agent);
    event AgentRestored(address indexed agent);
    event OperatorChanged(address indexed operator);

    error ZeroAddress();
    error ZeroAmount();
    error AmountTooLarge();
    error InvoiceExpired();
    error BadSignature();
    error InvoiceExists();
    error NotPaid();
    error NotOperator();
    error NotAllowed();
    error TooEarly();
    error AgentNotAllowed();
    error OverPerOrderCap(uint256 amount, uint256 cap);
    error OverDailyCap(uint256 requested, uint256 remaining);

    constructor(IERC20 usdc_, address treasury_, address operator_) EIP712("AevumPay", "1") {
        if (address(usdc_) == address(0) || treasury_ == address(0) || operator_ == address(0)) {
            revert ZeroAddress();
        }
        usdc = usdc_;
        treasury = treasury_;
        operator = operator_;
    }

    // ------------------------------------------------------------------ agent

    /// @notice Pay a seller-signed invoice. The caller must be the agent named in it.
    function pay(bytes32 invoiceId, uint256 amount, uint256 expiry, bytes calldata signature) external {
        Limit storage limit = limits[msg.sender];
        if (!limit.active) revert AgentNotAllowed();
        if (amount == 0) revert ZeroAmount();
        if (amount > type(uint96).max) revert AmountTooLarge();
        if (block.timestamp > expiry) revert InvoiceExpired();
        if (orders[invoiceId].state != State.None) revert InvoiceExists();

        _checkAndCount(limit, amount);

        bytes32 digest = invoiceDigest(invoiceId, msg.sender, amount, expiry);
        (address signer, ECDSA.RecoverError err,) = ECDSA.tryRecover(digest, signature);
        if (err != ECDSA.RecoverError.NoError || signer != operator) revert BadSignature();

        orders[invoiceId] = Order({
            agent: msg.sender,
            amount: uint96(amount),
            paidAt: uint40(block.timestamp),
            state: State.Paid
        });
        usdc.safeTransferFrom(msg.sender, address(this), amount);
        emit Paid(invoiceId, msg.sender, amount);
    }

    /// @notice Take a paid invoice back after the delay if the seller did not settle.
    function refund(bytes32 invoiceId) external {
        Order storage o = orders[invoiceId];
        if (o.state != State.Paid) revert NotPaid();
        bool byAgent = msg.sender != operator;
        if (byAgent) {
            if (msg.sender != o.agent) revert NotAllowed();
            if (block.timestamp < uint256(o.paidAt) + AGENT_REFUND_DELAY) revert TooEarly();
        }
        o.state = State.Refunded;
        usdc.safeTransfer(o.agent, o.amount);
        emit Refunded(invoiceId, o.agent, o.amount, byAgent);
    }

    // ----------------------------------------------------------------- seller

    /// @notice Release a paid invoice to the treasury once the goods are delivered.
    function settle(bytes32 invoiceId) external {
        if (msg.sender != operator) revert NotOperator();
        Order storage o = orders[invoiceId];
        if (o.state != State.Paid) revert NotPaid();
        o.state = State.Settled;
        usdc.safeTransfer(treasury, o.amount);
        emit Settled(invoiceId, o.amount);
    }

    /// @notice Refund a paid invoice at any time, before settlement.
    function refundBySeller(bytes32 invoiceId) external {
        if (msg.sender != operator) revert NotOperator();
        Order storage o = orders[invoiceId];
        if (o.state != State.Paid) revert NotPaid();
        o.state = State.Refunded;
        usdc.safeTransfer(o.agent, o.amount);
        emit Refunded(invoiceId, o.agent, o.amount, false);
    }

    /// @notice Enroll an agent or change its caps. `perOrder` = 0 removes the agent.
    function setAgentLimit(address agent, uint96 perOrder, uint96 daily) external {
        if (msg.sender != operator) revert NotOperator();
        if (agent == address(0)) revert ZeroAddress();
        if (perOrder == 0) revert ZeroAmount();
        if (daily < perOrder) revert OverDailyCap(perOrder, daily);
        limits[agent] = Limit({
            perOrder: perOrder,
            daily: daily,
            spentToday: 0,
            windowStart: uint40(block.timestamp),
            active: true
        });
        emit AgentLimitSet(agent, perOrder, daily);
    }

    /// @notice Pause an agent at once. Paid invoices stay settleable.
    function revokeAgent(address agent) external {
        if (msg.sender != operator) revert NotOperator();
        limits[agent].active = false;
        emit AgentRevoked(agent);
    }

    /// @notice Unpause an agent. The daily counter starts again at zero.
    function restoreAgent(address agent) external {
        if (msg.sender != operator) revert NotOperator();
        Limit storage l = limits[agent];
        if (l.perOrder == 0) revert AgentNotAllowed();
        l.active = true;
        l.spentToday = 0;
        l.windowStart = uint40(block.timestamp);
        emit AgentRestored(agent);
    }

    function setOperator(address newOperator) external {
        if (msg.sender != operator) revert NotOperator();
        if (newOperator == address(0)) revert ZeroAddress();
        operator = newOperator;
        emit OperatorChanged(newOperator);
    }

    // ------------------------------------------------------------------ views

    /// @notice EIP-712 digest of an invoice, for off-chain signing and checks.
    function invoiceDigest(bytes32 invoiceId, address agent, uint256 amount, uint256 expiry)
        public
        view
        returns (bytes32)
    {
        return _hashTypedDataV4(keccak256(abi.encode(QUOTE_TYPEHASH, invoiceId, agent, amount, expiry)));
    }

    /// @notice tUSD8 left for this agent in the current daily window.
    function remainingToday(address agent) external view returns (uint256) {
        Limit memory l = limits[agent];
        if (block.timestamp >= uint256(l.windowStart) + DAY) return l.daily;
        return l.daily > l.spentToday ? l.daily - l.spentToday : 0;
    }

    function _checkAndCount(Limit storage l, uint256 amount) private {
        if (amount > l.perOrder) revert OverPerOrderCap(amount, l.perOrder);
        if (block.timestamp >= uint256(l.windowStart) + DAY) {
            l.windowStart = uint40(block.timestamp);
            l.spentToday = 0;
        }
        uint256 remaining = l.daily > l.spentToday ? uint256(l.daily) - l.spentToday : 0;
        if (amount > remaining) revert OverDailyCap(amount, remaining);
        l.spentToday = uint96(uint256(l.spentToday) + amount);
    }
}
