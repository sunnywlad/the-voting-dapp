// SPDX-License-Identifier: MIT

pragma solidity 0.8.28;

/// @title Voting : un processus de vote de propositions à tour unique, restreint par whitelist,
///        avec tours de départage en cas d'égalité
/// @author Wladimir Blaise
/// @notice Processus piloté par l'owner : enregistrer les votants, collecter les propositions,
///         voter, puis dépouiller. Si le dépouillement constate plusieurs propositions à égalité
///         au meilleur score, la session rouvre pour un nouveau tour restreint aux propositions
///         à égalité, jusqu'à MAX_ROUNDS tours au total. Si le dernier tour reste à égalité,
///         l'owner choisit le vainqueur parmi les propositions à égalité.
/// @dev Aucune boucle nulle part dans ce contrat : la proposition gagnante est suivie de façon
///      incrémentale par setVote, y compris entre les tours de départage. Déployé en clone
///      EIP-1167 par VotingFactory, voir initialize et le natspec de owner pour le piège clone.
contract Voting {

    /// @notice Id de la proposition actuellement en tête du vote, pour le tour en cours.
    /// @dev Mis à jour de façon incrémentale par setVote, remis à 0 (GENESIS) à chaque tour.
    ///      PACKING : winningProposalID/winningCount/tiedLeadersCount, retypés en uint128/uint64/
    ///      uint64, tiennent dans UN SEUL slot ; sûr par construction, bornés sous leurs plafonds.
    uint128 public winningProposalID;

    /// @notice Nombre de votes du leader du tour en cours (c'est-à-dire le compteur de
    ///         proposalsArray[winningProposalID] dans voteCountsByRound[currentRound]).
    /// @dev Maintenu en parallèle de winningProposalID par setVote, remis à 0 à chaque tour.
    ///      Voir le natspec de winningProposalID pour le packing du trio.
    uint64 public winningCount;

    /// @notice Nombre de propositions DISTINCTES partageant actuellement le meilleur score
    ///         de ce tour.
    /// @dev 0 sans vote, 1 avec un leader incontesté, >1 en égalité ; suit ce compte sans jamais
    ///      itérer proposalsArray, car un vote n'incrémente un compteur que de 1 exactement.
    ///      Repasse à 1 sur un nouveau leader strict (setVote), à 0 à chaque nouveau tour.
    uint64 public tiedLeadersCount;

    /// @notice Instantané du score gagnant du tour précédent, utilisé pour filtrer l'éligibilité
    ///         à partir du tour 2 (voir setVote).
    /// @dev Fixé par tallyVotes juste avant d'incrémenter currentRound, inutilisé tant que
    ///      currentRound == 1. Reste en uint256, hors packing : écrit une fois par tour, jamais
    ///      sur le chemin chaud de setVote.
    uint256 public previousWinningCount;

    /// @notice L'administrateur du vote, celui qui pilote tout le workflow.
    /// @dev Fixé une fois par initialize, jamais par le constructeur (voir currentRound) ; immuable
    ///      ensuite, sans transferOwnership. PACKING : déclaré juste avant currentRound/
    ///      awaitingOwnerTieBreak/workflowStatus, ces quatre champs partagent UN SEUL slot.
    address public owner;

    /// @notice Tour de vote en cours, débutant à 1.
    /// @dev PIÈGE CLONE : un clone n'exécute jamais le constructeur, son storage démarre à zéro ;
    ///      d'où l'absence d'initialiseur `= 1`, posé par initialize. Sert de clé dans
    ///      voteCountsByRound et de référence pour Voter.lastVotedRound. Packé avec owner.
    uint8 public currentRound;

    /// @notice Plafond strict du nombre de tours de vote qu'une égalité peut déclencher.
    /// @dev Si le tour MAX_ROUNDS lui-même se termine à égalité, le contrat cesse de tenter de
    ///      départager par le vote et laisse l'owner décider via resolveTie (voir
    ///      awaitingOwnerTieBreak).
    uint8 public constant MAX_ROUNDS = 3;

    /// @notice True une fois que le tour MAX_ROUNDS s'est terminé toujours à égalité, en attente
    ///         que l'owner appelle resolveTie.
    /// @dev Délibérément PAS un nouveau membre de WorkflowStatus : le workflow reste à
    ///      VotingSessionEnded pour ne pas décaler par leur index tous les statuts que le frontend
    ///      code en dur ; ce bool est le seul bit d'info à lire en plus. Packé avec owner.
    bool public awaitingOwnerTieBreak;

    /// @notice Nombre maximum de propositions qu'un seul votant peut soumettre.
    /// @dev Plafond PAR VOTANT, pas global : un plafond global permettrait aux premiers proposants
    ///      de remplir le quota et de censurer ceux qui soumettent plus tard, ce qui est pire.
    uint8 public constant MAX_PROPOSALS_PER_VOTER = 3;

    /// @notice Longueur maximale, en octets, du message joint à une demande d'enregistrement.
    /// @dev Sans plafond, requestRegistration deviendrait un canal de publication arbitraire dans
    ///      les logs, coûteux mais illimité. 140 octets suffisent à se présenter à l'owner.
    uint256 public constant MAX_REQUEST_MESSAGE_LENGTH = 140;

    /// @notice État par votant.
    /// @dev Packé dans un seul slot de 32 octets (bool+bool+uint8+uint8+uint224). lastVotedRound
    ///      remplace hasVoted : un votant a voté au tour COURANT ssi lastVotedRound == currentRound,
    ///      ce qui réinitialise "a voté" entre les tours à coût de storage ZÉRO, sans boucle.
    struct Voter {
        bool isRegistered;
        bool hasRequested;
        uint8 proposalsCount;
        uint8 lastVotedRound;
        uint224 votedProposalId;
    }

    /// @notice Vue en mémoire seule d'un Voter, telle qu'exposée aux appelants de getVoter.
    /// @dev Conserve l'ABI externe déjà connue (hasVoted est DÉRIVÉ, pas stocké, voir getVoter).
    ///      votedProposalId est élargi en uint256 sans effet sur l'encodage ABI, qui utilise de
    ///      toute façon un mot de 32 octets quelle que soit la taille du uint.
    struct VoterView {
        bool isRegistered;
        bool hasVoted;
        uint8 proposalsCount;
        uint256 votedProposalId;
    }

    /// @notice Vue MÉMOIRE d'une proposition et son compteur de votes, telle qu'exposée par
    ///         getOneProposal. Ne correspond à aucun type stocké en storage.
    /// @dev voteCount est reconstruit à l'appel depuis voteCountsByRound[currentRound][_id], voir
    ///      getOneProposal ; proposalsArray ne stocke que description (voir plus bas).
    struct ProposalView {
        string description;
        uint voteCount;
    }

    /// @notice Les étapes du processus de vote, dans l'ordre où l'owner doit les enchaîner.
    enum WorkflowStatus {
        RegisteringVoters,
        ProposalsRegistrationStarted,
        ProposalsRegistrationEnded,
        VotingSessionStarted,
        VotingSessionEnded,
        VotesTallied
    }

    /// @notice Étape courante du processus de vote.
    /// @dev Packé avec owner, currentRound et awaitingOwnerTieBreak dans le même slot de storage,
    ///      voir le natspec de owner pour le détail du packing.
    WorkflowStatus public workflowStatus;

    /// @notice Descriptions de toutes les propositions soumises, l'index 0 étant GENESIS.
    /// @dev Ne stocke QUE description : voteCount n'est jamais écrit ici, il vit dans
    ///      voteCountsByRound (voir plus bas) et n'est recombiné en struct ProposalView qu'en mémoire,
    ///      par getOneProposal. Jamais redimensionné entre les tours (voir setVote).
    string[] proposalsArray;

    /// @notice Registre des votants par adresse.
    mapping(address => Voter) voters;

    /// @notice Compteurs de votes par tour, par proposition.
    /// @dev C'est ce qui est réellement dépouillé en direct. Indexer par tour donne à chaque
    ///      nouveau tour un compteur neuf à zéro par proposition, à coût gaz NUL et sans boucle :
    ///      un slot de mapping non touché se lit simplement comme 0.
    mapping(uint8 => mapping(uint256 => uint256)) private voteCountsByRound;

    /// @notice Émis dès qu'un votant est whitelisté.
    /// @param voterAddress L'adresse qui a été enregistrée.
    event VoterRegistered(address indexed voterAddress);

    /// @notice Émis lorsqu'une adresse demande à être enregistrée comme votant.
    /// @dev N'accorde AUCUN droit : addVoter reste l'unique porte d'entrée dans la whitelist. Sert
    ///      de base de données au panneau d'administration de l'owner, qui filtre ces logs pour
    ///      approuver chaque demandeur d'un clic.
    /// @param requester L'adresse qui a demandé son enregistrement.
    /// @param message Message libre du demandeur à l'owner, éventuellement vide. Jamais stocké,
    ///        seulement émis : il vit dans les logs publics, à jamais et pour tous, l'owner ne
    ///        peut que l'ignorer, pas l'effacer. Plafonné par MAX_REQUEST_MESSAGE_LENGTH.
    event RegistrationRequested(address indexed requester, string message);

    /// @notice Émis chaque fois que l'owner fait avancer le processus.
    /// @param previousStatus L'étape que le workflow quittait.
    /// @param newStatus L'étape que le workflow a atteinte.
    event WorkflowStatusChange(WorkflowStatus previousStatus, WorkflowStatus newStatus);

    /// @notice Émis lorsqu'une nouvelle proposition est enregistrée.
    /// @dev description n'est délibérément PAS indexé : un champ indexé ne stocke que son hash
    ///      keccak256, pas la chaîne elle-même, ce qui empêcherait le frontend de la relire depuis
    ///      les logs. proposer alimente aussi le tableau de bord "propositions par votant".
    /// @param proposalId Index de la nouvelle proposition dans proposalsArray.
    /// @param proposer L'adresse du votant qui a soumis cette proposition.
    /// @param description Le texte de la proposition tel que soumis.
    event ProposalRegistered(uint256 indexed proposalId, address indexed proposer, string description);

    /// @notice Émis lorsqu'un votant whitelisté dépose son vote.
    /// @param voter L'adresse du votant.
    /// @param proposalId L'id de la proposition pour laquelle il a voté.
    event Voted(address indexed voter, uint indexed proposalId);

    /// @notice Émis lorsque tallyVotes détecte une égalité et rouvre le vote pour un nouveau tour.
    /// @param round Le nouveau currentRound qui vient de démarrer.
    event TieBreakStarted(uint8 round);

    /// @notice Émis lorsque l'owner départage une égalité au tour MAX_ROUNDS via resolveTie.
    /// @param proposalId La proposition choisie par l'owner comme vainqueur final.
    event TieResolvedByOwner(uint256 proposalId);

    /// @notice Émis lorsque le tour MAX_ROUNDS se termine toujours à égalité et que la décision
    ///         passe à l'owner.
    /// @dev Sans cet événement, la transition d'awaitingOwnerTieBreak serait invisible dans les
    ///      logs : le statut du workflow ne change pas, seul le flag bascule.
    event TieAwaitingOwnerResolution();

    /// @notice Levée quand une fonction réservée à l'owner est appelée par une autre adresse.
    error NotTheOwner();

    /// @notice Levée quand initialize est appelée alors que owner est déjà défini.
    /// @dev owner != address(0) est le témoin d'une initialisation déjà survenue, aussi bien pour
    ///      un clone déjà initialisé que pour un appel direct sur l'implémentation (voir le
    ///      natspec du constructeur).
    error AlreadyInitialized();

    /// @notice Levée quand initialize reçoit address(0) comme owner.
    error InvalidOwner();

    /// @notice Levée quand requestRegistration est appelée par une adresse déjà whitelistée.
    error VoterAlreadyRegistered();

    /// @notice Levée quand requestRegistration est rappelée par une adresse qui avait déjà
    ///         demandé son enregistrement.
    error AlreadyRequested();

    /// @notice Levée quand le message joint à requestRegistration dépasse
    ///         MAX_REQUEST_MESSAGE_LENGTH octets.
    error RequestMessageTooLong();

    /// @notice Levée quand une adresse non enregistrée appelle une fonction réservée aux votants.
    error NotAVoter();

    /// @notice Levée quand addProposal reçoit une description vide.
    error EmptyProposal();

    /// @notice Levée quand un votant a déjà soumis MAX_PROPOSALS_PER_VOTER propositions.
    error MaxProposalsPerVoterReached();

    /// @notice Levée quand un votant ayant déjà voté au tour courant rappelle setVote.
    error VoterAlreadyVoted();

    /// @notice Levée quand setVote cible un id hors des bornes de proposalsArray.
    error ProposalNotFound();

    /// @notice Levée quand setVote (tour >= 2) ou resolveTie cible une proposition qui n'était
    ///         pas parmi les leaders à égalité du tour en cours de résolution.
    error NotATiedProposal();

    /// @notice Levée quand une fonction est appelée hors de l'étape de workflow attendue.
    /// @param expected L'étape que la fonction exige.
    /// @param current L'étape réellement en cours.
    error WrongWorkflowStatus(WorkflowStatus expected, WorkflowStatus current);

    /// @notice Levée quand tallyVotes est appelée alors qu'une égalité du tour MAX_ROUNDS est
    ///         déjà en attente de resolveTie.
    error TieBreakPendingOwnerResolution();

    /// @notice Levée quand resolveTie est appelée alors qu'il n'y a aucun départage en attente.
    error NoTieToResolve();

    /// @notice Adresse morte utilisée comme owner de l'implémentation, jamais un vote réel.
    address constant IMPLEMENTATION_OWNER = 0x000000000000000000000000000000000000dEaD;

    /// @dev Restreint une fonction à l'owner du vote.
    modifier onlyOwner() {
        if (msg.sender != owner) revert NotTheOwner();
        _;
    }

    /// @dev Restreint une fonction à une étape précise du workflow, placé APRÈS onlyOwner/
    ///      onlyVoters dans la liste des modificateurs pour préserver leur priorité de revert.
    modifier atStatus(WorkflowStatus expected) {
        if (workflowStatus != expected) revert WrongWorkflowStatus(expected, workflowStatus);
        _;
    }

    /// @notice Déploie l'IMPLÉMENTATION, jamais un vote utilisable directement.
    /// @dev owner est mis à une adresse morte (IMPLEMENTATION_OWNER) plutôt qu'à address(0), qui
    ///      laisserait initialize appelable sur l'implémentation elle-même (le guard
    ///      AlreadyInitialized ne mord que si owner est déjà non nul), ou au déployeur.
    constructor() {
        owner = IMPLEMENTATION_OWNER;
    }

    /// @notice Initialise un clone fraîchement déployé par VotingFactory : fixe son owner et pose
    ///         l'état que le constructeur posait auparavant.
    /// @dev PIÈGE CLONE (voir currentRound) : remplace le constructeur, qu'un clone n'exécute
    ///      jamais, pour owner et currentRound = 1. Appelable une seule fois : AlreadyInitialized
    ///      bloque le front-running de VotingFactory.createVoting et tout ré-appel ultérieur.
    /// @param _owner L'adresse qui devient l'administrateur de ce vote.
    function initialize(address _owner) external {
        if (owner != address(0)) revert AlreadyInitialized();
        if (_owner == address(0)) revert InvalidOwner();
        owner = _owner;
        currentRound = 1;
    }

    /// @dev Restreint une fonction aux adresses enregistrées via addVoter.
    modifier onlyVoters() {
        if (!voters[msg.sender].isRegistered) revert NotAVoter();
        _;
    }

    // ::::::::::::: GETTERS ::::::::::::: //

    /// @notice Lit l'état stocké d'un votant.
    /// @dev hasVoted est DÉRIVÉ, pas stocké : vrai ssi lastVotedRound == currentRound (voir le
    ///      natspec de Voter pour la réinitialisation par tour gratuite que ça permet).
    /// @param _addr L'adresse à consulter.
    /// @return Une struct VoterView exposant la forme familière { isRegistered, hasVoted,
    ///         proposalsCount, votedProposalId }.
    function getVoter(address _addr) external onlyVoters view returns (VoterView memory) {
        Voter storage voter = voters[_addr];
        return VoterView({
            isRegistered: voter.isRegistered,
            hasVoted: voter.lastVotedRound == currentRound,
            proposalsCount: voter.proposalsCount,
            votedProposalId: voter.votedProposalId
        });
    }

    /// @notice Lit une proposition, avec son compteur de votes pour le tour EN COURS.
    /// @dev voteCount est reconstruit en mémoire depuis voteCountsByRound[currentRound][_id] ;
    ///      proposalsArray ne stocke que la description (voir son natspec).
    /// @param _id Index dans proposalsArray.
    /// @return La struct ProposalView à cet index, voteCount reflétant le tour en cours.
    function getOneProposal(uint _id) external onlyVoters view returns (ProposalView memory) {
        return ProposalView({
            description: proposalsArray[_id],
            voteCount: voteCountsByRound[currentRound][_id]
        });
    }

    // ::::::::::::: REGISTRATION ::::::::::::: //

    /// @notice Whiteliste une adresse en tant que votant.
    /// @dev Réservé à l'owner, et uniquement tant que le workflow est à RegisteringVoters.
    /// @param _addr L'adresse à enregistrer.
    function addVoter(address _addr) external onlyOwner atStatus(WorkflowStatus.RegisteringVoters) {
        if (voters[_addr].isRegistered) revert VoterAlreadyRegistered();

        voters[_addr].isRegistered = true;
        emit VoterRegistered(_addr);
    }

    /// @notice Signale à l'owner qu'une adresse souhaite être enregistrée comme votant.
    /// @dev Callable par QUICONQUE ; n'accorde toujours AUCUN droit (voir RegistrationRequested).
    ///      hasRequested (packé dans Voter) sert d'anti-spam en storage : sans lui une adresse
    ///      pourrait réémettre l'événement indéfiniment et polluer les logs de l'owner.
    /// @param _message Message libre à l'owner, éventuellement vide, plafonné à
    ///        MAX_REQUEST_MESSAGE_LENGTH octets (voir le natspec de RegistrationRequested).
    function requestRegistration(string calldata _message) external atStatus(WorkflowStatus.RegisteringVoters) {
        if (voters[msg.sender].isRegistered) revert VoterAlreadyRegistered();
        if (voters[msg.sender].hasRequested) revert AlreadyRequested();
        if (bytes(_message).length > MAX_REQUEST_MESSAGE_LENGTH) revert RequestMessageTooLong();

        voters[msg.sender].hasRequested = true;
        emit RegistrationRequested(msg.sender, _message);
    }

    // ::::::::::::: PROPOSAL ::::::::::::: //

    /// @notice Soumet une nouvelle proposition.
    /// @dev Revert si la description est vide, ou si l'appelant a déjà atteint
    ///      MAX_PROPOSALS_PER_VOTER (un plafond par votant uniquement, voir le natspec de cette
    ///      constante pour comprendre pourquoi il n'y a délibérément pas de plafond global).
    /// @param _desc Le texte de la proposition.
    function addProposal(string calldata _desc)
        external
        onlyVoters
        atStatus(WorkflowStatus.ProposalsRegistrationStarted)
    {
        if (bytes(_desc).length == 0) revert EmptyProposal();

        Voter storage voter = voters[msg.sender];
        if (voter.proposalsCount >= MAX_PROPOSALS_PER_VOTER) revert MaxProposalsPerVoterReached();
        voter.proposalsCount++;

        proposalsArray.push(_desc);
        emit ProposalRegistered(proposalsArray.length - 1, msg.sender, _desc);
    }

    // ::::::::::::: VOTE ::::::::::::: //

    /// @notice Dépose le vote de l'appelant pour une proposition, pour le tour en cours.
    /// @dev Maintient winningProposalID/winningCount/tiedLeadersCount de façon incrémentale : un
    ///      dépassement strict repasse tiedLeadersCount à 1, une égalité l'incrémente. Dès le tour
    ///      2, seules les propositions à égalité du tour PRÉCÉDENT sont votables (test O(1)).
    /// @param _id Index dans proposalsArray de la proposition votée.
    function setVote(uint _id) external onlyVoters atStatus(WorkflowStatus.VotingSessionStarted) {
        Voter storage voter = voters[msg.sender];
        if (voter.lastVotedRound == currentRound) revert VoterAlreadyVoted();
        if (_id >= proposalsArray.length) revert ProposalNotFound();
        if (currentRound >= 2 && !_isTiedLeader(currentRound - 1, _id, previousWinningCount)) {
            revert NotATiedProposal();
        }

        voter.votedProposalId = uint224(_id);
        voter.lastVotedRound = currentRound;

        uint256 newCount = ++voteCountsByRound[currentRound][_id];

        if (newCount > winningCount) {
            winningProposalID = uint128(_id);
            winningCount = uint64(newCount);
            tiedLeadersCount = 1;
        } else if (newCount == winningCount) {
            tiedLeadersCount++;
        }

        emit Voted(msg.sender, _id);
    }

    // ::::::::::::: STATE ::::::::::::: //

    /// @notice Ouvre la phase d'enregistrement des propositions et sème la proposition GENESIS.
    /// @dev La proposition GENESIS est ajoutée à l'index 0 sans émettre ProposalRegistered, par
    ///      conception : le frontend compte sur son silence.
    function startProposalsRegistering() external onlyOwner atStatus(WorkflowStatus.RegisteringVoters) {
        proposalsArray.push("GENESIS");
        _changeStatus(WorkflowStatus.ProposalsRegistrationStarted);
    }

    /// @notice Ferme la phase d'enregistrement des propositions.
    function endProposalsRegistering() external onlyOwner atStatus(WorkflowStatus.ProposalsRegistrationStarted) {
        _changeStatus(WorkflowStatus.ProposalsRegistrationEnded);
    }

    /// @notice Ouvre la session de vote.
    function startVotingSession() external onlyOwner atStatus(WorkflowStatus.ProposalsRegistrationEnded) {
        _changeStatus(WorkflowStatus.VotingSessionStarted);
    }

    /// @notice Ferme la session de vote.
    function endVotingSession() external onlyOwner atStatus(WorkflowStatus.VotingSessionStarted) {
        _changeStatus(WorkflowStatus.VotingSessionEnded);
    }

    /// @notice Finalise le processus, ou rouvre le vote pour un tour de départage, ou transmet
    ///         la décision à l'owner si le tour MAX_ROUNDS est toujours à égalité.
    /// @dev Pure transition de statut/compteurs, sans boucle : tiedLeadersCount <= 1 (zéro vote
    ///      inclus) finalise vers VotesTallied ; > 1 avec tours restants rouvre un tour ; > 1 au
    ///      tour MAX_ROUNDS passe la main à l'owner via awaitingOwnerTieBreak.
    function tallyVotes() external onlyOwner atStatus(WorkflowStatus.VotingSessionEnded) {
        if (awaitingOwnerTieBreak) revert TieBreakPendingOwnerResolution();

        if (tiedLeadersCount <= 1) {
            _changeStatus(WorkflowStatus.VotesTallied);
        } else if (currentRound < MAX_ROUNDS) {
            previousWinningCount = winningCount;
            currentRound++;
            winningProposalID = 0;
            winningCount = 0;
            tiedLeadersCount = 0;
            emit TieBreakStarted(currentRound);
            _changeStatus(WorkflowStatus.VotingSessionStarted);
        } else {
            awaitingOwnerTieBreak = true;
            emit TieAwaitingOwnerResolution();
        }
    }

    /// @notice Laisse l'owner choisir le vainqueur final quand le tour MAX_ROUNDS est toujours
    ///         à égalité.
    /// @dev Appelable uniquement si awaitingOwnerTieBreak vaut true. _id doit vérifier
    ///      voteCountsByRound[currentRound][_id] == winningCount, que tallyVotes a laissé intact.
    ///      Retréci en uint128 à l'écriture, sûr par construction (voir winningProposalID).
    /// @param _id L'id de proposition choisi par l'owner parmi les leaders à égalité.
    function resolveTie(uint256 _id) external onlyOwner {
        if (!awaitingOwnerTieBreak) revert NoTieToResolve();
        if (_id >= proposalsArray.length) revert ProposalNotFound();
        if (!_isTiedLeader(currentRound, _id, winningCount)) revert NotATiedProposal();

        winningProposalID = uint128(_id);
        awaitingOwnerTieBreak = false;

        emit TieResolvedByOwner(_id);
        _changeStatus(WorkflowStatus.VotesTallied);
    }

    // ::::::::::::: INTERNAL ::::::::::::: //

    /// @dev Transitionne workflowStatus et émet WorkflowStatusChange(ancien, nouveau).
    /// @param to La nouvelle étape à écrire.
    function _changeStatus(WorkflowStatus to) internal {
        WorkflowStatus previous = workflowStatus;
        workflowStatus = to;
        emit WorkflowStatusChange(previous, to);
    }

    /// @dev Vérifie qu'une proposition partageait le score de référence au tour donné, sans
    ///      itérer proposalsArray (voir le natspec de tiedLeadersCount).
    /// @return True si voteCountsByRound[round][_id] == refCount.
    function _isTiedLeader(uint8 round, uint256 _id, uint256 refCount) internal view returns (bool) {
        return voteCountsByRound[round][_id] == refCount;
    }
}
