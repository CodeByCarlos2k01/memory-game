// Cache DOM elements
const $ = (id) => document.getElementById(id);
const grid = $('grid');
const modal = $('modal');
const resultOverlay = $('result-overlay');
const questionEl = $('question');
const optionsEl = $('options');
const timerBar = $('timer-bar');
const feedbackEl = $('feedback');
const nextBtn = $('next-penalty-btn');
const instructionEl = $('penalty-instruction');
const p1Score = $('p1-score');
const p2Score = $('p2-score');
const p1Change = $('p1-change');
const p2Change = $('p2-change');
const p1Card = $('p1-card');
const p2Card = $('p2-card');
const p1NameEl = $('p1-name');
const p2NameEl = $('p2-name');

const emojis = ['🍎', '🍊', '🍋', '🍇', '🍓', '🍒', '🥝', '🍌'];
let cards = [], flippedCards = [], currentPlayer = 1, scores = [0, 0], matchedPairs = 0;
let problems = [], usedProblems = new Set(), canFlip = true, timerInterval;
let isPenaltyMode = false, penaltyTurn = 1, penaltyResults = [false, false];

// Game State
let gameMode = 'local'; // 'local', 'single', 'multi'
let difficulty = 'easy';
let playerNames = ["Jogador 1", "Jogador 2"];
let aiMemory = new Map(); // cardIndex -> emoji
let socket = null;
let myPlayerNumber = 1; // 1 or 2
let isMyTurn = true;
let currentRoom = null;
let isPrivateRoom = false;

// Screens Management
function showScreen(screenId) {
    document.querySelectorAll('.screen').forEach(s => s.classList.remove('active'));
    $(screenId).classList.add('active');
    resultOverlay.style.display = 'none';
    
    const subtitles = {
        'initial-screen': 'Matemático ✦ Diversão Garantida',
        'local-setup-screen': 'Modo 1v1 Local',
        'singleplayer-setup-screen': 'Modo Singleplayer',
        'multiplayer-setup-screen': 'Modo Multiplayer',
        'game-view': gameMode === 'local' ? '1v1 Local' : gameMode === 'single' ? 'Contra Máquina' : 'Multiplayer Online'
    };
    if (subtitles[screenId]) $('mode-subtitle').textContent = subtitles[screenId];
}

function selectDifficulty(diff, btn) {
    difficulty = diff;
    document.querySelectorAll('.diff-btn').forEach(b => b.classList.remove('selected'));
    btn.classList.add('selected');
}

function startLocalGame() {
    gameMode = 'local';
    const n1 = $('p1-name-input').value.trim();
    const n2 = $('p2-name-input').value.trim();
    playerNames = [n1 || "Jogador 1", n2 || "Jogador 2"];
    p1NameEl.textContent = playerNames[0];
    p2NameEl.textContent = playerNames[1];
    isMyTurn = true;
    initGame();
    showScreen('game-view');
}

function startSingleplayerGame() {
    gameMode = 'single';
    const n1 = $('sp-name-input').value.trim();
    playerNames = [n1 || "Jogador 1", "Máquina"];
    p1NameEl.textContent = playerNames[0];
    p2NameEl.textContent = playerNames[1];
    isMyTurn = true;
    initGame();
    showScreen('game-view');
}

// Multiplayer Logic
function mpContinue() {
    const name = $('mp-name-input').value.trim();
    if (!name) { alert("Por favor, digite seu nome."); return; }
    playerNames[0] = name;
    initSocket();
    showScreen('multiplayer-conn-screen');
}

function initSocket() {
    if (socket) return;
    socket = io(window.location.origin);

    socket.on('opponentMismatch', () => {
        // O oponente errou, desvira qualquer carta local que possa estar virada
        const allCards = grid.children;
        for (let card of allCards) {
            if (!card.classList.contains('matched')) {
                card.classList.remove('flipped');
            }
        }
        flippedCards = [];
    });

    socket.on('roomCreated', (code) => {
        currentRoom = code;
        $('room-code-display').textContent = code;
        $('lobby-creating').style.display = 'block';
        $('lobby-searching').style.display = 'none';
        showScreen('multiplayer-lobby-screen');
    });

    socket.on('joinError', (msg) => { alert(msg); });

    socket.on('gameStart', (data) => {
        // Limpa timer se estiver rodando
        clearInterval(timerInterval);
        
        gameMode = 'multi';
        currentRoom = data.room;
        playerNames = data.players;
        myPlayerNumber = data.yourIndex + 1;
        isPrivateRoom = data.isPrivate;
        p1NameEl.textContent = playerNames[0];
        p2NameEl.textContent = playerNames[1];
        
        // Limpa completamente o estado
        matchedPairs = 0;
        scores = [0, 0];
        flippedCards = [];
        canFlip = true;
        isPenaltyMode = false;
        penaltyTurn = 1;
        penaltyResults = [false, false];
        usedProblems.clear();
        
        setupMultiplayerBoard(data.board);
        currentPlayer = data.starter + 1;
        isMyTurn = (currentPlayer === myPlayerNumber);
        
        updateScoresUI();
        updateActivePlayer();
        showScreen('game-view');
    });

    socket.on('restartRequested', () => {
        const agree = confirm("O oponente deseja jogar novamente. Aceita?");
        socket.emit('restartResponse', { room: currentRoom, agree: agree });
        if (agree) {
            // Já limpa o estado enquanto espera o servidor
            resultOverlay.style.display = 'none';
            modal.style.display = 'none';
        }
    });

    socket.on('restartDeclined', () => {
        alert("O oponente recusou o reinício da partida.");
    });

    socket.on('gameRestarted', (data) => {
        // Limpa timer se estiver rodando
        clearInterval(timerInterval);
        
        // Fecha todos os overlays
        modal.style.display = 'none';
        resultOverlay.style.display = 'none';
        
        // Limpa completamente o estado
        matchedPairs = 0;
        scores = [0, 0];
        flippedCards = [];
        canFlip = true;
        isPenaltyMode = false;
        penaltyTurn = 1;
        penaltyResults = [false, false];
        usedProblems.clear();
        
        // Configura o novo jogo
        setupMultiplayerBoard(data.board);
        
        if (data.yourIndex !== undefined) {
            myPlayerNumber = data.yourIndex + 1;
        }
        
        currentPlayer = data.starter + 1;
        isMyTurn = (currentPlayer === myPlayerNumber);
        
        updateScoresUI();
        updateActivePlayer();
        showScreen('game-view');
    });

    socket.on('cardFlipped', (data) => {
        const card = grid.children[data.index];
        flipCard(card, true);
    });

    socket.on('matchUpdate', (data) => {
        scores = data.scores;
        matchedPairs = data.matched;
        updateScoresUI();
        
        // Marca as cartas do par como matched
        if (data.matchIndices && data.matchIndices.length === 2) {
            data.matchIndices.forEach(idx => {
                const card = grid.children[idx];
                if (card && !card.classList.contains('matched')) {
                    card.classList.add('matched');
                }
            });
        }
    });

    socket.on('turnSwitched', (data) => {
        currentPlayer = data.nextPlayer;
        isMyTurn = (currentPlayer === myPlayerNumber);
        updateActivePlayer();
        canFlip = true;
        flippedCards = [];
    });

    socket.on('checkEndGame', (data) => {
        scores = data.scores;
        if (scores[0] === scores[1]) {
            socket.emit('startPenalty', { room: currentRoom });
        } else {
            showWinner(scores[0] > scores[1] ? 1 : 2);
        }
    });

    socket.on('penaltyModeStart', () => {
        isPenaltyMode = true;
        showMathQuestion();
    });

    socket.on('penaltyOutcome', (data) => {
        const [res1, res2] = data.results;
        if (res1 && !res2) { modal.style.display = 'none'; showWinner(1); }
        else if (!res1 && res2) { modal.style.display = 'none'; showWinner(2); }
        else {
            feedbackEl.innerHTML = '⚡ Empate nos pênaltis! Nova rodada...';
            feedbackEl.style.color = '#fdcb6e';
            setTimeout(showMathQuestion, 2000);
        }
    });

    socket.on('opponentDisconnected', () => {
        alert("Oponente desconectou. Você venceu!");
        showScreen('initial-screen');
    });
}

function mpCreateRoom() { socket.emit('createRoom', { name: playerNames[0] }); }
function showMpJoinInput() { $('join-error').style.display = 'none'; showScreen('multiplayer-join-screen'); }
function mpJoinRoom() {
    const code = $('room-code-input').value.trim();
    if (code.length !== 6) return;
    socket.emit('joinRoom', { code, name: playerNames[0] });
}
function mpQuickMatch() {
    $('lobby-creating').style.display = 'none';
    $('lobby-searching').style.display = 'block';
    showScreen('multiplayer-lobby-screen');
    socket.emit('quickMatch', { name: playerNames[0] });
}
function mpCancel() { socket.emit('cancelSearch'); showScreen('multiplayer-conn-screen'); }

function setupMultiplayerBoard(boardData) {
    // Limpa completamente o grid e reseta variáveis relacionadas
    grid.innerHTML = '';
    flippedCards = [];
    canFlip = true;
    
    const fragment = document.createDocumentFragment();
    boardData.forEach((emoji, i) => {
        const card = document.createElement('div');
        card.className = 'card';
        card.dataset.emoji = emoji;
        card.dataset.index = i;
        card.innerHTML = '<div class="card-face card-back"></div><div class="card-face card-front">' + emoji + '</div>';
        card.addEventListener('click', () => {
            if (gameMode === 'multi' && !isMyTurn) return;
            flipCard(card);
        });
        fragment.appendChild(card);
    });
    grid.appendChild(fragment);
}

// Confetti
function createConfetti() {
    const canvas = document.createElement('canvas');
    canvas.style.cssText = 'position:fixed;top:0;left:0;width:100%;height:100%;pointer-events:none;z-index:1001;';
    document.body.appendChild(canvas);
    const ctx = canvas.getContext('2d');
    canvas.width = window.innerWidth;
    canvas.height = window.innerHeight;
    const particles = [];
    const emojisConfetti = ['🎉', '🎊', '✨', '💫', '⭐', '🌟', '🏆'];
    for (let i = 0; i < 50; i++) {
        particles.push({
            x: Math.random() * canvas.width, y: -20,
            emoji: emojisConfetti[Math.floor(Math.random() * emojisConfetti.length)],
            speed: Math.random() * 3 + 2, rotation: Math.random() * 360,
            rotSpeed: (Math.random() - 0.5) * 5, size: Math.random() * 20 + 15
        });
    }
    let frame = 0;
    function animate() {
        ctx.clearRect(0, 0, canvas.width, canvas.height);
        particles.forEach(p => {
            p.y += p.speed; p.rotation += p.rotSpeed;
            ctx.save(); ctx.translate(p.x, p.y); ctx.rotate(p.rotation * Math.PI / 180);
            ctx.font = `${p.size}px Arial`; ctx.fillText(p.emoji, 0, 0); ctx.restore();
        });
        if (frame++ < 180 && particles.some(p => p.y < canvas.height + 50)) requestAnimationFrame(animate);
        else canvas.remove();
    }
    requestAnimationFrame(animate);
}

function shuffle(arr) {
    for (let i = arr.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [arr[i], arr[j]] = [arr[j], arr[i]];
    }
    return arr;
}

async function loadProblems() {
    try {
        const res = await fetch('banco-problemas.json');
        problems = await res.json();
    } catch (e) {
        console.error("Erro ao carregar problemas:", e);
        problems = [{nivel:1,enunciado:"Quanto é 2 + 2?",alternativas:["3","4","5","6"],respostaCorreta:1}];
    }
}

function initGame() {
    scores = [0, 0]; currentPlayer = 1; matchedPairs = 0; flippedCards = [];
    usedProblems.clear(); canFlip = true; isPenaltyMode = false; aiMemory.clear();
    updateScoresUI(); updateActivePlayer();
    resultOverlay.style.display = 'none'; modal.style.display = 'none';
    grid.innerHTML = '';
    const gameEmojis = shuffle([...emojis, ...emojis]);
    const fragment = document.createDocumentFragment();
    gameEmojis.forEach((emoji, i) => {
        const card = document.createElement('div');
        card.className = 'card'; card.dataset.emoji = emoji; card.dataset.index = i;
        card.innerHTML = '<div class="card-face card-back"></div><div class="card-face card-front">' + emoji + '</div>';
        card.addEventListener('click', () => {
            if (gameMode === 'multi' && !isMyTurn) return;
            if (gameMode === 'single' && currentPlayer === 2) return;
            flipCard(card);
        });
        fragment.appendChild(card);
    });
    grid.appendChild(fragment);
}

function updateScoresUI() {
    p1Score.textContent = scores[0]; p2Score.textContent = scores[1];
    p1Change.textContent = p1Change.className = 'score-change';
    p2Change.textContent = p2Change.className = 'score-change';
}

function handleReset() {
    if (gameMode === 'multi') {
        // Fecha o resultOverlay se estiver aberto
        resultOverlay.style.display = 'none';
        modal.style.display = 'none';
        
        if (!isPrivateRoom) {
            // Partida rápida: volta direto para a tela inicial
            showScreen('initial-screen');
            if (socket) {
                socket.disconnect();
                socket = null;
            }
        } else if (isPrivateRoom) {
            // Sala privada: solicita reinício ao oponente
            socket.emit('requestRestart', { room: currentRoom });
        }
    } else {
        initGame();
    }
}

function flipCard(card, remote = false) {
    if (!remote && (!canFlip || card.classList.contains('flipped') || card.classList.contains('matched') || flippedCards.length >= 2)) return;
    if (remote && (card.classList.contains('flipped') || card.classList.contains('matched'))) return;

    if (gameMode === 'multi' && !remote && isMyTurn) {
        socket.emit('flipCard', { index: card.dataset.index, room: currentRoom });
    }

    card.classList.add('flipped');

    // Apenas viradas locais participam da lógica de jogo
    if (!remote) {
        flippedCards.push(card);
        if (gameMode === 'single') {
            aiMemory.set(parseInt(card.dataset.index), card.dataset.emoji);
        }
        if (flippedCards.length === 2) {
            canFlip = false;
            setTimeout(checkMatch, 600);
        }
    }
}

function checkMatch() {
    const [c1, c2] = flippedCards;
    if (c1.dataset.emoji === c2.dataset.emoji) {
        // ACERTOU
        c1.classList.add('matched'); 
        c2.classList.add('matched');
        
        if (gameMode === 'multi' && isMyTurn) {
            socket.emit('matchSync', { 
                room: currentRoom, 
                scores, 
                matched: matchedPairs,
                matchIndices: [parseInt(c1.dataset.index), parseInt(c2.dataset.index)]  // ← adicionado
            });
        }

        if (gameMode === 'single') {
            aiMemory.delete(parseInt(c1.dataset.index)); 
            aiMemory.delete(parseInt(c2.dataset.index));
        }
        
        const prev = scores[currentPlayer - 1];
        scores[currentPlayer - 1] += 2; 
        matchedPairs++;
        updateScoresWithAnimation(currentPlayer, prev);
        flippedCards = [];
        
        if (gameMode === 'multi' && isMyTurn) {
            socket.emit('matchSync', { 
                room: currentRoom, 
                scores, 
                matched: matchedPairs 
            });
        }
        
        if (matchedPairs === 8) { 
            if (gameMode !== 'multi') endGame();
        } else { 
            canFlip = true; 
            if (gameMode === 'single' && currentPlayer === 2) {
                setTimeout(aiTurn, 1000); 
            }
        }
    } else {
        // ERROU
        if (gameMode === 'multi') {
            socket.emit('mismatch', { room: currentRoom });
            if (isMyTurn) {
                showMathQuestion();
            } else {
                // Se não é meu turno, só espera o oponente
                // As cartas serão desviradas quando o turno voltar
                flippedCards = [];
                canFlip = false;
            }
        } else {
            showMathQuestion();
        }
    }
}

function aiTurn() {
    if (currentPlayer !== 2 || !canFlip) return;
    const memChance = difficulty === 'easy' ? 0.3 : difficulty === 'medium' ? 0.6 : 0.9;
    const actualMemory = new Map();
    aiMemory.forEach((emoji, idx) => { if (Math.random() < memChance) actualMemory.set(idx, emoji); });
    let knownPair = null;
    const emojiToIndices = {};
    actualMemory.forEach((emoji, idx) => { if (!emojiToIndices[emoji]) emojiToIndices[emoji] = []; emojiToIndices[emoji].push(idx); });
    for (const emoji in emojiToIndices) { if (emojiToIndices[emoji].length >= 2) { knownPair = emojiToIndices[emoji].slice(0, 2); break; } }
    let firstCard, secondCard;
    if (knownPair) { firstCard = grid.children[knownPair[0]]; secondCard = grid.children[knownPair[1]]; }
    else {
        const available = Array.from(grid.children).filter(c => !c.classList.contains('matched') && !c.classList.contains('flipped'));
        firstCard = available[Math.floor(Math.random() * available.length)];
        let knownSecondIdx = -1;
        actualMemory.forEach((emoji, idx) => { if (emoji === firstCard.dataset.emoji && idx !== parseInt(firstCard.dataset.index)) knownSecondIdx = idx; });
        if (knownSecondIdx !== -1) secondCard = grid.children[knownSecondIdx];
        else { const stillAvailable = available.filter(c => c !== firstCard); secondCard = stillAvailable[Math.floor(Math.random() * stillAvailable.length)]; }
    }
    setTimeout(() => { flipCard(firstCard); setTimeout(() => flipCard(secondCard), 1000); }, 1000);
}

function updateScoresWithAnimation(player, prev) {
    const scoreEl = player === 1 ? p1Score : p2Score;
    const changeEl = player === 1 ? p1Change : p2Change;
    const diff = scores[player - 1] - prev;
    scoreEl.textContent = scores[player - 1];
    scoreEl.classList.add('score-pop');
    setTimeout(() => scoreEl.classList.remove('score-pop'), 500);
    if (diff !== 0) {
        changeEl.textContent = diff > 0 ? '+' + diff : diff;
        changeEl.className = 'score-change ' + (diff > 0 ? 'show-plus' : 'show-minus');
        setTimeout(() => { changeEl.textContent = ''; changeEl.className = 'score-change'; }, 1500);
    }
}

function updateActivePlayer() {
    p1Card.classList.toggle('active', currentPlayer === 1);
    p2Card.classList.toggle('active', currentPlayer === 2);
}

function switchTurn() {
    currentPlayer = currentPlayer === 1 ? 2 : 1;
    
    if (gameMode === 'multi') {
        isMyTurn = (currentPlayer === myPlayerNumber);
        // Sempre emite o evento, independente de quem é o turno
        socket.emit('switchTurn', { 
            room: currentRoom, 
            nextPlayer: currentPlayer 
        });
    }
    
    updateActivePlayer();
}

function getLevel() { const p = matchedPairs / 8; return p <= 0.33 ? 1 : p <= 0.66 ? 2 : 3; }
function getTimeLimit(level) { return isPenaltyMode ? 10 : level === 1 ? 20 : level === 2 ? 15 : 12; }

function showMathQuestion() {
    if (gameMode === 'single' && currentPlayer === 2) { aiAnswer(); return; }
    const level = isPenaltyMode ? 3 : getLevel();
    let pool = problems.filter(p => p.nivel === level && !usedProblems.has(p.enunciado));
    if (!pool.length) pool = problems.filter(p => p.nivel === level);
    const q = pool[Math.floor(Math.random() * pool.length)];
    usedProblems.add(q.enunciado);
    renderQuestion(q);
}

function aiAnswer() {
    const level = getLevel();
    const chances = { easy: [0.5, 0.4, 0.3], medium: [0.7, 0.6, 0.45], hard: [0.85, 0.75, 0.6] };
    const hitChance = chances[difficulty][level - 1];
    const isCorrect = Math.random() < hitChance;
    setTimeout(() => {
        if (!isCorrect) { const prev = scores[currentPlayer - 1]; scores[currentPlayer - 1] -= 1; updateScoresWithAnimation(currentPlayer, prev); }
        flippedCards.forEach(c => c.classList.remove('flipped')); flippedCards = [];
        switchTurn(); canFlip = true;
    }, 1500);
}

function renderQuestion(q) {
    feedbackEl.textContent = ''; nextBtn.style.display = 'none'; optionsEl.style.pointerEvents = 'auto'; timerBar.classList.remove('warning');
    instructionEl.style.display = (isPenaltyMode && gameMode !== 'multi') ? 'block' : 'none';
    if (isPenaltyMode && gameMode !== 'multi') instructionEl.textContent = '⚽ Vez do Jogador ' + penaltyTurn;
    questionEl.textContent = q.enunciado; optionsEl.innerHTML = '';
    q.alternativas.forEach((alt, i) => {
        const btn = document.createElement('button'); btn.className = 'option-btn'; btn.textContent = alt;
        btn.onclick = () => handleAnswer(i, q.respostaCorreta); optionsEl.appendChild(btn);
    });
    modal.style.display = 'flex';
    const timeLimit = getTimeLimit(q.nivel); let timeLeft = timeLimit; timerBar.style.width = '100%'; clearInterval(timerInterval);
    timerInterval = setInterval(() => {
        timeLeft -= 0.1; timerBar.style.width = Math.max(0, (timeLeft / timeLimit) * 100) + '%';
        if (timeLeft <= 3) timerBar.classList.add('warning');
        if (timeLeft <= 0) { clearInterval(timerInterval); handleAnswer(-1, q.respostaCorreta); }
    }, 100);
}

function handleAnswer(selected, correct) {
    clearInterval(timerInterval); 
    optionsEl.style.pointerEvents = 'none';
    const btns = optionsEl.children; 
    const isCorrect = selected === correct;
    
    if (selected !== -1) {
        btns[selected].classList.add(isCorrect ? 'correct' : 'wrong');
    }
    btns[correct].classList.add('correct');

    if (gameMode === 'multi' && isPenaltyMode) {
        socket.emit('submitPenalty', { room: currentRoom, correct: isCorrect });
        feedbackEl.innerHTML = 'Aguardando oponente...';
        return;
    }

    if (isPenaltyMode) {
        penaltyResults[penaltyTurn - 1] = isCorrect;
        feedbackEl.innerHTML = isCorrect ? '✅ Acertou!' : '❌ Errou!';
        feedbackEl.style.color = isCorrect ? '#00b894' : '#e17055';
        setTimeout(() => { 
            if (penaltyTurn === 1) preparePenaltyTurn2(); 
            else checkPenaltyEnd(); 
        }, 1500);
        return;
    }
    
    if (!isCorrect) {
        const prev = scores[currentPlayer - 1]; 
        scores[currentPlayer - 1] -= 1;
        updateScoresWithAnimation(currentPlayer, prev);
        feedbackEl.innerHTML = '❌ Errou! -1 ponto'; 
        feedbackEl.style.color = '#e17055';
    } else { 
        feedbackEl.innerHTML = '✅ Acertou! Pontuação mantida.'; 
        feedbackEl.style.color = '#00b894'; 
    }
    
    setTimeout(() => {
        modal.style.display = 'none'; 
        
        // Desvira as cartas localmente
        flippedCards.forEach(c => c.classList.remove('flipped'));
        flippedCards = []; 
        
        if (gameMode === 'multi') {
            // Atualiza scores no servidor
            socket.emit('matchSync', { 
                room: currentRoom, 
                scores, 
                matched: matchedPairs 
            });
            
            // Troca o turno
            const nextPlayer = currentPlayer === 1 ? 2 : 1;
            socket.emit('switchTurn', { 
                room: currentRoom, 
                nextPlayer: nextPlayer 
            });
            
            currentPlayer = nextPlayer;
            isMyTurn = (currentPlayer === myPlayerNumber);
            updateActivePlayer();
        } else {
            switchTurn(); 
        }
        
        canFlip = true;
        if (gameMode === 'single' && currentPlayer === 2) {
            setTimeout(aiTurn, 1000);
        }
    }, 2000);
}

function endGame() { if (scores[0] === scores[1]) startPenaltyMode(); else showWinner(scores[0] > scores[1] ? 1 : 2); }
function showWinner(winner) {
    createConfetti();
    $('winner-text').textContent = playerNames[winner - 1] + ' Venceu!';
    $('final-scores').textContent = 'Placar Final: ' + scores[0] + ' x ' + scores[1];
    
    // Mostra o botão Jogar Novamente para todos no multiplayer
    const restartBtn = resultOverlay.querySelector('.btn-reset');
    if (gameMode === 'multi') {
        restartBtn.style.display = 'block';
    } else {
        restartBtn.style.display = 'block';
    }
    
    resultOverlay.style.display = 'flex';
}
function startPenaltyMode() { isPenaltyMode = true; penaltyTurn = 1; penaltyResults = [false, false]; showMathQuestion(); }
function preparePenaltyTurn2() {
    questionEl.textContent = 'Preparado, ' + playerNames[1] + '?'; optionsEl.innerHTML = ''; timerBar.style.width = '0%';
    timerBar.classList.remove('warning'); feedbackEl.textContent = ''; instructionEl.style.display = 'none';
    nextBtn.style.display = 'block'; nextBtn.onclick = () => { penaltyTurn = 2; showMathQuestion(); };
}
function checkPenaltyEnd() {
    const [p1, p2] = penaltyResults;
    if (p1 && !p2) { modal.style.display = 'none'; showWinner(1); }
    else if (!p1 && p2) { modal.style.display = 'none'; showWinner(2); }
    else {
        feedbackEl.innerHTML = '⚡ Empate nos pênaltis! Nova rodada...'; feedbackEl.style.color = '#fdcb6e';
        setTimeout(() => { penaltyTurn = 1; penaltyResults = [false, false]; showMathQuestion(); }, 2000);
    }
}
loadProblems();
showScreen('initial-screen');
