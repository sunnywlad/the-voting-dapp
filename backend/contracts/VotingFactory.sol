// SPDX-License-Identifier: MIT

pragma solidity 0.8.28;

import {Clones} from "@openzeppelin/contracts/proxy/Clones.sol";
import {Voting} from "./voting.sol";

/// @title VotingFactory - déploie des instances de Voting en clones EIP-1167
/// @author Wladimir Blaise
/// @notice Point d'entrée unique pour créer un nouveau vote : createVoting déploie un clone
///         minimal de Voting et l'initialise atomiquement avec l'appelant comme owner.
/// @dev Permissionless et volontairement SANS owner : la factory ne détient aucun fonds, ne
///      possède aucun paramètre modifiable, et ne fait que déployer des clones vers une
///      implémentation immuable. Un owner ajouterait une surface d'attaque sans aucun bénéfice.
contract VotingFactory {
    /// @notice Adresse de l'implémentation Voting que tous les clones délèguent.
    /// @dev immutable : inscrite dans le bytecode plutôt qu'en storage, donc aucun setter, aucun
    ///      slot à corrompre après déploiement.
    address public immutable implementation;

    /// @notice Vrai pour toute adresse de clone effectivement créée par cette factory.
    /// @dev Garde-fou anti-phishing du frontend : une URL /vote/[address] n'est un vote légitime
    ///      que si isFromFactory[address] vaut true, ce qui exclut tout contrat Voting déployé
    ///      (ou cloné) hors de cette factory.
    mapping(address => bool) public isFromFactory;

    /// @notice Longueur maximale, en octets, du sujet optionnel joint à la création d'un vote.
    /// @dev Même discipline que MAX_REQUEST_MESSAGE_LENGTH côté Voting : sans plafond, subject
    ///      deviendrait un canal de publication arbitraire dans les logs.
    uint256 public constant MAX_SUBJECT_LENGTH = 140;

    /// @notice Levée quand subject dépasse MAX_SUBJECT_LENGTH octets.
    error SubjectTooLong();

    /// @notice Émis à chaque nouveau vote créé.
    /// @dev Le blockNumber de ce log sert de deploymentBlock au frontend pour borner ses getLogs
    ///      sur le clone créé. subject n'est délibérément PAS indexé (un champ indexé ne stocke
    ///      que son hash) ni jamais écrit en storage : il ne vit que dans ce log, coût nul.
    /// @param voting L'adresse du clone Voting nouvellement déployé.
    /// @param owner L'adresse qui administre ce vote (l'appelant de createVoting).
    /// @param subject Intitulé libre du vote, éventuellement vide, plafonné à
    ///        MAX_SUBJECT_LENGTH octets.
    event VotingCreated(address indexed voting, address indexed owner, string subject);

    /// @notice Déploie l'implémentation Voting que tous les clones futurs délégueront.
    /// @dev La factory déploie elle-même l'implémentation plutôt que de la recevoir en argument :
    ///      un seul module Ignition suffit, sans risque de câbler une implémentation non liée.
    constructor() {
        implementation = address(new Voting());
    }

    /// @notice Crée un nouveau vote : déploie un clone de Voting et le confie à l'appelant.
    /// @dev Clone et initialize(msg.sender) s'exécutent dans la MÊME transaction : aucune fenêtre
    ///      de front-running n'existe entre déploiement et prise de possession (voir
    ///      AlreadyInitialized côté Voting). subject est optionnel, jamais écrit en storage.
    /// @param subject Intitulé libre du vote, éventuellement vide, plafonné à
    ///        MAX_SUBJECT_LENGTH octets.
    /// @return voting L'adresse du clone Voting nouvellement créé et initialisé.
    function createVoting(string calldata subject) external returns (address voting) {
        if (bytes(subject).length > MAX_SUBJECT_LENGTH) revert SubjectTooLong();

        voting = Clones.clone(implementation);
        Voting(voting).initialize(msg.sender);

        isFromFactory[voting] = true;
        emit VotingCreated(voting, msg.sender, subject);
    }
}
