const express = require('express');
const http = require('http');
const { Server } = require('socket.io');
const path = require('path');

const app = express();
const server = http.createServer(app);
const io = new Server(server);

app.use(express.static(path.join(__dirname, '/')));

const rooms = new Map(); // code -> { players: [{id, name}], board: [], currentPlayer: 0, scores: [0,0], matched: 0, penaltyResults: {}, isPrivate: boolean }
const quickMatchQueue = [];

function generateRoomCode() {
    return Math.floor(100000 + Math.random() * 900000).toString();
}

function createBoard() {
    const emojis = ['🍎', '🍊', '🍋', '🍇', '🍓', '🍒', '🥝', '🍌'];
    const board = [...emojis, ...emojis];
    for (let i = board.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [board[i], board[j]] = [board[j], board[i]];
    }
    return board;
}

function restartRoom(io, rooms, code) {
    const room = rooms.get(code);
    if (room) {
        room.board = createBoard();
        room.scores = [0, 0];
        room.matched = 0;
        room.currentPlayer = 0;
        room.penaltyResults = {};
        
        // Emite para cada jogador com seu índice correto
        room.players.forEach((player, index) => {
            io.to(player.id).emit('gameRestarted', {
                board: room.board,
                starter: 0,
                yourIndex: index  // ← ADICIONE ISTO
            });
        });
    }
}

io.on('connection', (socket) => {
    console.log('User connected:', socket.id);

    socket.on('mismatch', (data) => {
        // Notifica o oponente que houve um erro
        // para que ele saiba que as cartas serão resetadas
        socket.to(data.room).emit('opponentMismatch');
    });

    socket.on('createRoom', (data) => {
        const code = generateRoomCode();
        rooms.set(code, {
            players: [{ id: socket.id, name: data.name }],
            board: createBoard(),
            currentPlayer: 0,
            scores: [0, 0],
            matched: 0,
            penaltyResults: {},
            isPrivate: true
        });
        socket.join(code);
        socket.emit('roomCreated', code);
    });

    socket.on('joinRoom', (data) => {
        const room = rooms.get(data.code);
        if (room && room.players.length === 1) {
            room.players.push({ id: socket.id, name: data.name });
            socket.join(data.code);
            
            const players = room.players.map(p => p.name);
            io.to(data.code).emit('gameStart', {
                room: data.code,
                players: players,
                board: room.board,
                starter: 0,
                yourIndex: 1, // For the one joining
                isPrivate: true
            });
            // Also notify the creator
            room.players[0].id && io.to(room.players[0].id).emit('gameStart', {
                room: data.code,
                players: players,
                board: room.board,
                starter: 0,
                yourIndex: 0,
                isPrivate: true
            });
        } else {
            socket.emit('joinError', 'Sala não encontrada ou cheia.');
        }
    });

    socket.on('quickMatch', (data) => {
        if (quickMatchQueue.length > 0) {
            const opponent = quickMatchQueue.shift();
            const code = generateRoomCode();
            rooms.set(code, {
                players: [opponent, { id: socket.id, name: data.name }],
                board: createBoard(),
                currentPlayer: 0,
                scores: [0, 0],
                matched: 0,
                penaltyResults: {},
                isPrivate: false
            });
            
            // Ambos entram na sala Socket.IO
            socket.join(code);
            const opponentSocket = io.sockets.sockets.get(opponent.id);
            if (opponentSocket) {
                opponentSocket.join(code);
            }
            
            const players = [opponent.name, data.name];
            
            // Envia o evento gameStart para cada um com o yourIndex correto
            io.to(socket.id).emit('gameStart', {
                room: code,
                players: players,
                board: rooms.get(code).board,
                starter: 0,
                yourIndex: 1,      // jogador que entrou na fila agora (segundo jogador)
                isPrivate: false
            });
            
            io.to(opponent.id).emit('gameStart', {
                room: code,
                players: players,
                board: rooms.get(code).board,
                starter: 0,
                yourIndex: 0,      // jogador que já estava na fila (primeiro jogador)
                isPrivate: false
            });
        } else {
            quickMatchQueue.push({ id: socket.id, name: data.name });
        }
    });

    socket.on('cancelSearch', () => {
        const idx = quickMatchQueue.findIndex(p => p.id === socket.id);
        if (idx !== -1) quickMatchQueue.splice(idx, 1);
    });

    socket.on('flipCard', (data) => {
        socket.to(data.room).emit('cardFlipped', { index: data.index, player: socket.id });
    });

    socket.on('matchSync', (data) => {
        const room = rooms.get(data.room);
        if (room) {
            room.scores = data.scores;
            room.matched = data.matched;
            socket.to(data.room).emit('matchUpdate', { 
                scores: room.scores, 
                matched: room.matched,
                matchIndices: data.matchIndices  // ← repassa os índices
            });
            
            if (room.matched === 8) {
                io.to(data.room).emit('checkEndGame', { scores: room.scores });
            }
        }
    });

    socket.on('switchTurn', (data) => {
        socket.to(data.room).emit('turnSwitched', { nextPlayer: data.nextPlayer });
    });

    socket.on('startPenalty', (data) => {
        io.to(data.room).emit('penaltyModeStart');
    });

    socket.on('submitPenalty', (data) => {
        const room = rooms.get(data.room);
        if (room) {
            room.penaltyResults[socket.id] = data.correct;
            const playerIds = room.players.map(p => p.id);
            if (Object.keys(room.penaltyResults).length === 2) {
                const results = playerIds.map(id => room.penaltyResults[id]);
                io.to(data.room).emit('penaltyOutcome', { results });
                room.penaltyResults = {}; // Reset for next round if tie
            }
        }
    });

    socket.on('requestRestart', (data) => {
        console.log(`Reinício solicitado na sala ${data.room} por ${socket.id}`);
        const room = rooms.get(data.room);
        if (room && room.isPrivate) {
            // Notifica o outro jogador (não quem pediu)
            const otherPlayer = room.players.find(p => p.id !== socket.id);
            if (otherPlayer) {
                io.to(otherPlayer.id).emit('restartRequested');
            }
        }
    });

    socket.on('restartResponse', (data) => {
        console.log(`Resposta de reinício na sala ${data.room}: ${data.agree}`);
        const room = rooms.get(data.room);
        if (room && room.isPrivate) {
            if (data.agree) {
                restartRoom(io, rooms, data.room);
            } else {
                // Notifica quem pediu o reinício que foi recusado
                const otherPlayer = room.players.find(p => p.id !== socket.id);
                if (otherPlayer) {
                    io.to(otherPlayer.id).emit('restartDeclined');
                }
            }
        }
    });

    socket.on('hostRestart', (data) => {
        const room = rooms.get(data.room);
        if (room && room.players[0].id === socket.id) {
            restartRoom(io, rooms, data.room);
        }
    });

    socket.on('disconnect', () => {
        console.log('User disconnected:', socket.id);
        // Clean up rooms
        rooms.forEach((room, code) => {
            if (room.players.some(p => p.id === socket.id)) {
                socket.to(code).emit('opponentDisconnected');
                rooms.delete(code);
            }
        });
        // Clean up queue
        const idx = quickMatchQueue.findIndex(p => p.id === socket.id);
        if (idx !== -1) quickMatchQueue.splice(idx, 1);
    });
});

const PORT = process.env.PORT || 3000;
server.listen(PORT, () => {
    console.log(`Server running on port ${PORT}`);
});
