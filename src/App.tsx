import React, { useState, useEffect, useCallback, Component } from 'react';
import { Card, CardContent, CardHeader, CardTitle } from '@/src/components/ui/card';
import { Button } from '@/src/components/ui/button';
import { Input } from '@/src/components/ui/input';
import { Label } from '@/src/components/ui/label';
import { Users, UserCheck, UserX, Upload, Trash2, Edit2, CheckCircle2, Smartphone, QrCode, Copy, ClipboardPaste, X, FileDown, FileText, Download, LogIn, LogOut, RefreshCw, Settings, Search } from 'lucide-react';
import { BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer } from 'recharts';
import { QRCodeSVG } from 'qrcode.react';
import QRCode from 'qrcode';
import { Html5QrcodeScanner } from 'html5-qrcode';
import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import * as xlsx from 'xlsx';
import { GoogleGenAI, Type } from "@google/genai";
import { db, auth } from './firebase';
import { 
  collection, 
  doc, 
  onSnapshot, 
  setDoc,
  addDoc, 
  updateDoc, 
  deleteDoc, 
  getDoc, 
  getDocs, 
  query, 
  where, 
  orderBy, 
  writeBatch,
  serverTimestamp,
  increment,
  runTransaction
} from 'firebase/firestore';
import { 
  signInWithPopup, 
  GoogleAuthProvider, 
  onAuthStateChanged, 
  signOut,
  User
} from 'firebase/auth';

type Candidate = {
  id: string;
  name: string;
  symbol: string;
  photoUrl?: string;
  bio?: string;
  votes?: number;
  percentage?: number;
};

type Voter = {
  id: string;
  serialNumber: string;
  voterIdNumber: string;
  name: string;
  guardianName: string;
  guardianRelation: string;
  age: number;
  houseNumber: string;
  address: string;
  gender: string;
  voted: boolean;
  votedFor: string | null;
};

type Stats = {
  totalVoters: number;
  votedCount: number;
  notVotedCount: number;
  candidateStats: Candidate[];
};

type RegisteredApp = {
  id: string;
  deviceName: string;
  registeredAt: any;
  userAgent: string;
  ipAddress?: string;
  deviceId?: string;
};

enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId: string | undefined;
    email: string | null | undefined;
    emailVerified: boolean | undefined;
    isAnonymous: boolean | undefined;
    tenantId: string | null | undefined;
    providerInfo: {
      providerId: string;
      displayName: string | null;
      email: string | null;
      photoUrl: string | null;
    }[];
  }
}

function handleFirestoreError(error: unknown, operationType: OperationType, path: string | null) {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo: auth.currentUser?.providerData.map(provider => ({
        providerId: provider.providerId,
        displayName: provider.displayName,
        email: provider.email,
        photoUrl: provider.photoURL
      })) || []
    },
    operationType,
    path
  }
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  // In a real app, we might show a toast or error boundary
}

const GUARDIAN_RELATIONS = ['Father', 'Mother', 'Son', 'Daughter', 'Wife', 'Husband'];



export default function App() {
  return (
    <AppContent />
  );
}

function AppContent() {
  const [activeTab, setActiveTab] = useState<'dashboard' | 'voters' | 'candidates' | 'voting' | 'devices' | 'settings'>('dashboard');
  const [stats, setStats] = useState<Stats | null>(null);
  const [voters, setVoters] = useState<Voter[]>([]);
  const [candidates, setCandidates] = useState<Candidate[]>([]);
  const [registeredApps, setRegisteredApps] = useState<RegisteredApp[]>([]);
  const [electionSettings, setElectionSettings] = useState<{ isOpen: boolean; emblemUrl?: string }>({ isOpen: true });
  
  const [user, setUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);
  
  const [isRegistered, setIsRegistered] = useState(true);
  const [registerName, setRegisterName] = useState('');
  const [appUrl, setAppUrl] = useState('');
  
  const [showPasteModal, setShowPasteModal] = useState(false);
  const [pasteData, setPasteData] = useState('');

  // Search and filter states
  const [searchQuery, setSearchQuery] = useState('');
  const [candidateSearchQuery, setCandidateSearchQuery] = useState('');
  const [filterStatus, setFilterStatus] = useState<'all' | 'voted' | 'not_voted'>('all');

  // Confirmation dialog state
  const [confirmDialog, setConfirmDialog] = useState<{isOpen: boolean, message: string, onConfirm: () => void} | null>(null);

  // Form states
  const [editingVoter, setEditingVoter] = useState<Voter | null>(null);
  const [voterForm, setVoterForm] = useState({
    serialNumber: '', voterIdNumber: '', name: '', guardianName: '', guardianRelation: 'Father', age: '', houseNumber: '', address: '', gender: 'Male', voted: false
  });
  
  const [editingCandidate, setEditingCandidate] = useState<Candidate | null>(null);
  const [candidateForm, setCandidateForm] = useState({ name: '', symbol: '', photoUrl: '', bio: '' });

  const [selectedVoterForVoting, setSelectedVoterForVoting] = useState<string | null>(null);
  const [voterForQr, setVoterForQr] = useState<Voter | null>(null);
  const [isScanning, setIsScanning] = useState(false);
  const [showAdminRegistration, setShowAdminRegistration] = useState(false);

  // PWA Install Prompt State
  const [deferredPrompt, setDeferredPrompt] = useState<any>(null);

  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, (user) => {
      setUser(user);
      setAuthReady(true);
    });
    return () => unsubscribe();
  }, []);

  const urlElectionId = new URLSearchParams(window.location.search).get('e');
  const activeElectionId = urlElectionId || user?.uid || null;
  const isAdmin = !!user && user.uid === activeElectionId;

  // Set initial tab for non-admins
  useEffect(() => {
    if (authReady && activeElectionId && !isAdmin && activeTab === 'dashboard') {
      setActiveTab('voting');
    }
  }, [authReady, activeElectionId, isAdmin]);

  const handleLogin = async () => {
    const provider = new GoogleAuthProvider();
    try {
      await signInWithPopup(auth, provider);
    } catch (error) {
      console.error('Login failed:', error);
    }
  };

  const handleLogout = async () => {
    try {
      await signOut(auth);
    } catch (error) {
      console.error('Logout failed:', error);
    }
  };

  useEffect(() => {
    const handleBeforeInstallPrompt = (e: Event) => {
      e.preventDefault();
      setDeferredPrompt(e);
    };
    window.addEventListener('beforeinstallprompt', handleBeforeInstallPrompt);
    return () => window.removeEventListener('beforeinstallprompt', handleBeforeInstallPrompt);
  }, []);

  const handleInstallApp = async () => {
    if (!deferredPrompt) return;
    deferredPrompt.prompt();
    const { outcome } = await deferredPrompt.userChoice;
    if (outcome === 'accepted') {
      setDeferredPrompt(null);
    }
  };

  useEffect(() => {
    const checkRegistration = async () => {
      if (!activeElectionId) return;
      const id = localStorage.getItem('appRegisteredId');
      if (!id) {
        setIsRegistered(false);
        return;
      }
      try {
        const docRef = doc(db, 'users', activeElectionId, 'registered_apps', id);
        const docSnap = await getDoc(docRef);
        if (!docSnap.exists()) {
          localStorage.removeItem('appRegisteredId');
          localStorage.removeItem('appRegisteredName');
          setIsRegistered(false);
        }
      } catch (e) {
        // Ignore network errors, assume registered
      }
    };
    if (authReady) {
      checkRegistration();
    }
    setAppUrl(`${window.location.origin}?e=${activeElectionId || ''}`);
  }, [authReady, activeElectionId]);

  // Real-time listeners
  useEffect(() => {
    if (!authReady || !activeElectionId) return;

    const votersUnsubscribe = onSnapshot(collection(db, 'users', activeElectionId, 'voters'), (snapshot) => {
      const votersList = snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() } as Voter));
      setVoters(votersList);
    }, (error) => handleFirestoreError(error, OperationType.LIST, 'voters'));

    const candidatesUnsubscribe = onSnapshot(collection(db, 'users', activeElectionId, 'candidates'), (snapshot) => {
      const candidatesList = snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() } as Candidate));
      setCandidates(candidatesList);
    }, (error) => handleFirestoreError(error, OperationType.LIST, 'candidates'));

    const appsUnsubscribe = onSnapshot(collection(db, 'users', activeElectionId, 'registered_apps'), (snapshot) => {
      const appsList = snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() } as RegisteredApp));
      setRegisteredApps(appsList);
    }, (error) => handleFirestoreError(error, OperationType.LIST, 'registered_apps'));

    const settingsUnsubscribe = onSnapshot(doc(db, 'users', activeElectionId, 'settings', 'election'), (snapshot) => {
      if (snapshot.exists()) {
        setElectionSettings(snapshot.data() as { isOpen: boolean; emblemUrl?: string });
      }
    }, (error) => handleFirestoreError(error, OperationType.GET, 'settings/election'));

    return () => {
      votersUnsubscribe();
      candidatesUnsubscribe();
      appsUnsubscribe();
      settingsUnsubscribe();
    };
  }, [authReady, activeElectionId]);

  // Calculate stats from local state (since Firestore is real-time)
  useEffect(() => {
    const totalVoters = voters.length;
    const votedCount = voters.filter(v => v.voted).length;
    const notVotedCount = totalVoters - votedCount;
    
    const candidateStats = candidates.map(candidate => {
      const actualVotes = voters.filter(v => v.votedFor === candidate.id).length;
      return {
        ...candidate,
        votes: actualVotes,
        percentage: totalVoters > 0 ? parseFloat(((actualVotes / totalVoters) * 100).toFixed(2)) : 0
      };
    });

    setStats({
      totalVoters,
      votedCount,
      notVotedCount,
      candidateStats
    });
  }, [voters, candidates]);

  const handleRegisterApp = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      // Fetch IP address
      let ipAddress = 'Unknown';
      try {
        const ipRes = await fetch('https://api.ipify.org?format=json');
        const ipData = await ipRes.json();
        ipAddress = ipData.ip;
      } catch (err) {
        console.error('Failed to fetch IP:', err);
      }

      // Get or generate device ID
      let deviceId = localStorage.getItem('appDeviceId');
      if (!deviceId) {
        deviceId = crypto.randomUUID();
        localStorage.setItem('appDeviceId', deviceId);
      }

      const docRef = await addDoc(collection(db, 'users', activeElectionId, 'registered_apps'), {
        deviceName: registerName,
        userAgent: navigator.userAgent,
        ipAddress,
        deviceId,
        registeredAt: serverTimestamp()
      });
      localStorage.setItem('appRegisteredId', docRef.id);
      localStorage.setItem('appRegisteredName', registerName);
      setIsRegistered(true);
    } catch (error) {
      handleFirestoreError(error, OperationType.CREATE, 'registered_apps');
    }
  };

  const toggleElectionStatus = async () => {
    try {
      await setDoc(doc(db, 'users', activeElectionId, 'settings', 'election'), {
        isOpen: !electionSettings.isOpen,
        updatedAt: serverTimestamp()
      }, { merge: true });
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, 'settings/election');
    }
  };

  const handleEmblemUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    const reader = new FileReader();
    reader.onload = (event) => {
      const img = new Image();
      img.onload = async () => {
        const canvas = document.createElement('canvas');
        const MAX_WIDTH = 200;
        const MAX_HEIGHT = 200;
        let width = img.width;
        let height = img.height;

        if (width > height) {
          if (width > MAX_WIDTH) {
            height *= MAX_WIDTH / width;
            width = MAX_WIDTH;
          }
        } else {
          if (height > MAX_HEIGHT) {
            width *= MAX_HEIGHT / height;
            height = MAX_HEIGHT;
          }
        }

        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        ctx?.drawImage(img, 0, 0, width, height);
        
        const dataUrl = canvas.toDataURL('image/png');
        
        try {
          await setDoc(doc(db, 'users', activeElectionId, 'settings', 'election'), {
            emblemUrl: dataUrl,
            updatedAt: serverTimestamp()
          }, { merge: true });
        } catch (error) {
          handleFirestoreError(error, OperationType.WRITE, 'settings/election');
        }
      };
      img.src = event.target?.result as string;
    };
    reader.readAsDataURL(file);
  };

  const executeInBatches = async <T,>(items: T[], operation: (batch: any, item: T) => void) => {
    const CHUNK_SIZE = 400;
    for (let i = 0; i < items.length; i += CHUNK_SIZE) {
      const chunk = items.slice(i, i + CHUNK_SIZE);
      const batch = writeBatch(db);
      chunk.forEach(item => operation(batch, item));
      await batch.commit();
    }
  };

  const resetVotes = async () => {
    setConfirmDialog({
      isOpen: true,
      message: 'Are you sure you want to reset all votes? This will clear all voted statuses and candidate vote counts.',
      onConfirm: async () => {
        try {
          // Reset candidates
          await executeInBatches(candidates, (batch, candidate: Candidate) => {
            batch.update(doc(db, 'users', activeElectionId, 'candidates', candidate.id), { votes: 0 });
          });
          
          // Reset voters
          const votedVoters = voters.filter(v => v.voted);
          await executeInBatches(votedVoters, (batch, voter: Voter) => {
            batch.update(doc(db, 'users', activeElectionId, 'voters', voter.id), { voted: false, votedFor: null });
          });
          
          setConfirmDialog(null);
          alert('Election votes have been reset successfully.');
        } catch (error) {
          handleFirestoreError(error, OperationType.WRITE, 'bulk_reset');
        }
      }
    });
  };

  const generateVoterSlip = async (voter: Voter) => {
    const doc = new jsPDF();
    
    // Header
    doc.setFontSize(20);
    doc.text('VOTER IDENTIFICATION SLIP', 105, 20, { align: 'center' });
    doc.setFontSize(12);
    doc.text('ElectApp_Kvs2026', 105, 30, { align: 'center' });
    
    // Content
    doc.line(20, 35, 190, 35);
    
    const startY = 45;
    const lineHeight = 10;
    
    doc.setFont('helvetica', 'bold');
    doc.text('Voter Name:', 20, startY);
    doc.setFont('helvetica', 'normal');
    doc.text(voter.name, 70, startY);
    
    doc.setFont('helvetica', 'bold');
    doc.text('Voter ID:', 20, startY + lineHeight);
    doc.setFont('helvetica', 'normal');
    doc.text(voter.voterIdNumber || 'N/A', 70, startY + lineHeight);
    
    doc.setFont('helvetica', 'bold');
    doc.text('Serial No:', 20, startY + lineHeight * 2);
    doc.setFont('helvetica', 'normal');
    doc.text(voter.serialNumber || 'N/A', 70, startY + lineHeight * 2);
    
    doc.setFont('helvetica', 'bold');
    doc.text('Guardian:', 20, startY + lineHeight * 3);
    doc.setFont('helvetica', 'normal');
    doc.text(`${voter.guardianName} (${voter.guardianRelation})`, 70, startY + lineHeight * 3);
    
    doc.setFont('helvetica', 'bold');
    doc.text('Age / Gender:', 20, startY + lineHeight * 4);
    doc.setFont('helvetica', 'normal');
    doc.text(`${voter.age} / ${voter.gender}`, 70, startY + lineHeight * 4);
    
    doc.setFont('helvetica', 'bold');
    doc.text('Address:', 20, startY + lineHeight * 5);
    doc.setFont('helvetica', 'normal');
    doc.text(`${voter.houseNumber}, ${voter.address}`, 70, startY + lineHeight * 5);
    
    // Generate QR Code for PDF
    try {
      const qrData = JSON.stringify({
        id: voter.voterIdNumber,
        serial: voter.serialNumber,
        name: voter.name
      });
      const qrDataUrl = await QRCode.toDataURL(qrData);
      doc.addImage(qrDataUrl, 'PNG', 140, 40, 40, 40);
    } catch (err) {
      console.error('Failed to generate QR for PDF', err);
    }

    // Footer
    doc.line(20, startY + lineHeight * 7, 190, startY + lineHeight * 7);
    doc.setFontSize(10);
    doc.text('Please present this slip at the polling booth.', 105, startY + lineHeight * 8, { align: 'center' });
    doc.text('Generated on: ' + new Date().toLocaleString(), 105, startY + lineHeight * 9, { align: 'center' });
    
    doc.save(`voter_slip_${voter.voterIdNumber || voter.id}.pdf`);
  };

  const deleteRegisteredApp = async (id: string) => {
    setConfirmDialog({
      isOpen: true,
      message: 'Are you sure you want to remove this device?',
      onConfirm: async () => {
        try {
          await deleteDoc(doc(db, 'users', activeElectionId, 'registered_apps', id));
          setConfirmDialog(null);
        } catch (error) {
          handleFirestoreError(error, OperationType.DELETE, `registered_apps/${id}`);
        }
      }
    });
  };

  const filteredVoters = voters.filter(voter => {
    const matchesSearch = 
      (voter.name || '').toLowerCase().includes(searchQuery.toLowerCase()) ||
      (voter.voterIdNumber || '').toLowerCase().includes(searchQuery.toLowerCase()) ||
      (voter.serialNumber || '').toLowerCase().includes(searchQuery.toLowerCase());
      
    const matchesFilter = 
      filterStatus === 'all' ? true :
      filterStatus === 'voted' ? voter.voted :
      !voter.voted;
      
    return matchesSearch && matchesFilter;
  });

  // --- Export Functions ---
  const exportVotersExcel = () => {
    const ws = xlsx.utils.json_to_sheet(voters.map(v => ({
      'S.No': v.serialNumber || '-',
      'Voter ID': v.voterIdNumber || '-',
      'Name': v.name,
      'Guardian Name': v.guardianName,
      'Relation': v.guardianRelation,
      'Age': v.age,
      'House Number': v.houseNumber,
      'Address': v.address,
      'Gender': v.gender,
      'Status': v.voted ? 'Voted' : 'Not Voted'
    })));
    const wb = xlsx.utils.book_new();
    xlsx.utils.book_append_sheet(wb, ws, "Voters");
    xlsx.writeFile(wb, "Voters_List.xlsx");
  };

  const exportVotersPDF = () => {
    const doc = new jsPDF();
    doc.text("Voters List", 14, 15);
    autoTable(doc, {
      startY: 20,
      head: [['S.No', 'Voter ID', 'Name', 'Guardian', 'Age', 'Gender', 'Status']],
      body: voters.map(v => [
        v.serialNumber || '-',
        v.voterIdNumber || '-',
        v.name,
        `${v.guardianName} (${v.guardianRelation})`,
        v.age,
        v.gender || '-',
        v.voted ? 'Voted' : 'Not Voted'
      ]),
    });
    doc.save("Voters_List.pdf");
  };

  const exportResultsExcel = () => {
    if (!stats) return;
    const ws = xlsx.utils.json_to_sheet(stats.candidateStats.map(c => ({
      'Candidate Name': c.name,
      'Symbol': c.symbol,
      'Votes': c.votes,
      'Percentage': `${c.percentage}%`
    })));
    const wb = xlsx.utils.book_new();
    xlsx.utils.book_append_sheet(wb, ws, "Election_Results");
    xlsx.writeFile(wb, "Election_Results.xlsx");
  };

  const exportResultsPDF = () => {
    if (!stats) return;
    const doc = new jsPDF();
    doc.text("Election Results", 14, 15);
    doc.text(`Total Voters: ${stats.totalVoters} | Voted: ${stats.votedCount} | Not Voted: ${stats.notVotedCount}`, 14, 25);
    autoTable(doc, {
      startY: 30,
      head: [['Candidate Name', 'Symbol', 'Votes', 'Percentage']],
      body: stats.candidateStats.map(c => [
        c.name,
        c.symbol,
        c.votes,
        `${c.percentage}%`
      ]),
    });
    doc.save("Election_Results.pdf");
  };

  // --- Voter Actions ---
  const handleVoterSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const voterData = { ...voterForm, age: parseInt(voterForm.age) || 0 };
      if (editingVoter) {
        await updateDoc(doc(db, 'users', activeElectionId, 'voters', editingVoter.id), voterData);
      } else {
        await addDoc(collection(db, 'users', activeElectionId, 'voters'), { ...voterData, voted: false, votedFor: null });
      }
      setEditingVoter(null);
      setVoterForm({ serialNumber: '', voterIdNumber: '', name: '', guardianName: '', guardianRelation: 'Father', age: '', houseNumber: '', address: '', gender: 'Male', voted: false });
    } catch (error) {
      handleFirestoreError(error, editingVoter ? OperationType.UPDATE : OperationType.CREATE, 'voters');
    }
  };

  const deleteVoter = async (id: string) => {
    setConfirmDialog({
      isOpen: true,
      message: 'Are you sure you want to delete this voter?',
      onConfirm: async () => {
        try {
          await deleteDoc(doc(db, 'users', activeElectionId, 'voters', id));
          setConfirmDialog(null);
        } catch (error) {
          handleFirestoreError(error, OperationType.DELETE, `voters/${id}`);
        }
      }
    });
  };

  const deleteAllVoters = async () => {
    setConfirmDialog({
      isOpen: true,
      message: 'Are you absolutely sure you want to delete ALL voters? This action cannot be undone.',
      onConfirm: async () => {
        try {
          await executeInBatches(voters, (batch, v: Voter) => {
            batch.delete(doc(db, 'users', activeElectionId, 'voters', v.id));
          });
        } catch (error) {
          handleFirestoreError(error, OperationType.DELETE, 'voters');
        }
        setConfirmDialog(null);
      }
    });
  };

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    if (!e.target.files?.[0]) return;
    
    const file = e.target.files[0];
    const reader = new FileReader();
    
    if (file.name.toLowerCase().endsWith('.pdf')) {
      reader.onload = async (evt) => {
        try {
          const base64 = (evt.target?.result as string).split(',')[1];
          const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY! });
          
          const response = await ai.models.generateContent({
            model: 'gemini-3-flash-preview',
            contents: {
              parts: [
                {
                  inlineData: {
                    data: base64,
                    mimeType: 'application/pdf'
                  }
                },
                {
                  text: "Extract the list of voters from this document. Return a JSON array of objects, each with 'serialNumber', 'voterIdNumber', 'name', 'guardianName', 'guardianRelation', 'age', 'houseNumber', 'address', and 'gender'."
                }
              ]
            },
            config: {
              responseMimeType: "application/json",
              responseSchema: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    serialNumber: { type: Type.STRING },
                    voterIdNumber: { type: Type.STRING },
                    name: { type: Type.STRING },
                    guardianName: { type: Type.STRING },
                    guardianRelation: { type: Type.STRING },
                    age: { type: Type.NUMBER },
                    houseNumber: { type: Type.STRING },
                    address: { type: Type.STRING },
                    gender: { type: Type.STRING }
                  },
                  required: ["name"]
                }
              }
            }
          });
          
          const votersData = JSON.parse(response.text || '[]');
          
          await executeInBatches(votersData, (batch, v: any) => {
            const newVoterRef = doc(collection(db, 'users', activeElectionId, 'voters'));
            batch.set(newVoterRef, {
              serialNumber: String(v.serialNumber || ''),
              voterIdNumber: String(v.voterIdNumber || ''),
              name: String(v.name || ''),
              guardianName: String(v.guardianName || ''),
              guardianRelation: String(v.guardianRelation || 'Father'),
              age: Number(v.age) || 0,
              houseNumber: String(v.houseNumber || ''),
              address: String(v.address || ''),
              gender: String(v.gender || ''),
              voted: false,
              votedFor: null
            });
          });
          alert(`Successfully imported ${votersData.length} voters from PDF`);
        } catch (error) {
          console.error(error);
          alert('Failed to process PDF file. Please ensure it contains a valid list of voters.');
        }
      };
      reader.readAsDataURL(file);
    } else {
      reader.onload = async (evt) => {
        try {
          const data = evt.target?.result;
          const wb = xlsx.read(data, { type: 'array' });
          const wsname = wb.SheetNames[0];
          const ws = wb.Sheets[wsname];
          const jsonData = xlsx.utils.sheet_to_json(ws);
          
          await executeInBatches(jsonData, (batch, voter: any) => {
            const newVoterRef = doc(collection(db, 'users', activeElectionId, 'voters'));
            batch.set(newVoterRef, {
              serialNumber: String(voter['Serial Number'] || voter['Serial No'] || voter['S.No'] || voter['S.No.'] || voter['S No'] || voter['serialNumber'] || voter['Serial'] || ''),
              voterIdNumber: String(voter['Voter ID'] || voter['Voter Id'] || voter['Voters Id'] || voter['Voters ID'] || voter['ID Number'] || voter['EPIC No'] || voter['EPIC'] || voter['voterIdNumber'] || ''),
              name: String(voter['Name'] || voter['name'] || voter['Voter Name'] || voter['Voters Name'] || ''),
              guardianName: String(voter['Guardian Name'] || voter['guardianName'] || voter['Relative Name'] || voter['Father Name'] || voter['Husband Name'] || ''),
              guardianRelation: String(voter['Guardian Relation'] || voter['guardianRelation'] || voter['Relation'] || 'Father'),
              age: parseInt(voter['Age'] || voter['age']) || 0,
              houseNumber: String(voter['House Number'] || voter['houseNumber'] || voter['House No'] || ''),
              address: String(voter['Address'] || voter['address'] || ''),
              gender: String(voter['Gender'] || voter['gender'] || voter['Sex'] || ''),
              voted: false,
              votedFor: null
            });
          });
          alert(`Successfully imported ${jsonData.length} voters`);
        } catch (error) {
          console.error(error);
          alert('Failed to process Excel/CSV file');
        }
      };
      reader.readAsArrayBuffer(file);
    }
    e.target.value = '';
  };

  const handleCandidateFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    if (!e.target.files?.[0]) return;
    
    const file = e.target.files[0];
    const reader = new FileReader();
    
    if (file.name.toLowerCase().endsWith('.pdf')) {
      reader.onload = async (evt) => {
        try {
          const base64 = (evt.target?.result as string).split(',')[1];
          const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY! });
          
          const response = await ai.models.generateContent({
            model: 'gemini-3-flash-preview',
            contents: {
              parts: [
                {
                  inlineData: {
                    data: base64,
                    mimeType: 'application/pdf'
                  }
                },
                {
                  text: "Extract the list of candidates from this document. Return a JSON array of objects, each with 'name', 'symbol', and optionally 'bio'."
                }
              ]
            },
            config: {
              responseMimeType: "application/json",
              responseSchema: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    name: { type: Type.STRING },
                    symbol: { type: Type.STRING },
                    bio: { type: Type.STRING }
                  },
                  required: ["name", "symbol"]
                }
              }
            }
          });
          
          const candidatesData = JSON.parse(response.text || '[]');
          
          await executeInBatches(candidatesData, (batch, candidate: any) => {
            const newCandidateRef = doc(collection(db, 'users', activeElectionId, 'candidates'));
            batch.set(newCandidateRef, {
              name: String(candidate.name || ''),
              symbol: String(candidate.symbol || ''),
              bio: String(candidate.bio || ''),
              photoUrl: '',
              votes: 0
            });
          });
          alert(`Successfully imported ${candidatesData.length} candidates from PDF`);
        } catch (error) {
          console.error(error);
          alert('Failed to process PDF file. Please ensure it contains a valid list of candidates.');
        }
      };
      reader.readAsDataURL(file);
    } else {
      reader.onload = async (evt) => {
        try {
          const data = evt.target?.result;
          const wb = xlsx.read(data, { type: 'array' });
          const wsname = wb.SheetNames[0];
          const ws = wb.Sheets[wsname];
          const jsonData = xlsx.utils.sheet_to_json(ws);
          
          await executeInBatches(jsonData, (batch, candidate: any) => {
            const newCandidateRef = doc(collection(db, 'users', activeElectionId, 'candidates'));
            batch.set(newCandidateRef, {
              name: String(candidate['Name'] || candidate['name'] || candidate['Candidate Name'] || ''),
              symbol: String(candidate['Symbol'] || candidate['symbol'] || candidate['Party'] || ''),
              bio: String(candidate['Bio'] || candidate['bio'] || candidate['Description'] || ''),
              photoUrl: String(candidate['Photo URL'] || candidate['photoUrl'] || candidate['Photo'] || ''),
              votes: 0
            });
          });
          alert(`Successfully imported ${jsonData.length} candidates`);
        } catch (error) {
          console.error(error);
          alert('Failed to process Excel/CSV file');
        }
      };
      reader.readAsArrayBuffer(file);
    }
    e.target.value = '';
  };

  const handlePasteSubmit = async () => {
    if (!pasteData.trim()) return;
    
    const rows = pasteData.trim().split('\n').map(row => row.split('\t'));
    if (rows.length < 2) {
      alert("Please paste data including headers");
      return;
    }
    
    const normalizeHeader = (h: string) => {
      const clean = h.toLowerCase().replace(/[^a-z0-9]/g, '');
      if (['sno', 'serialno', 'serialnumber', 'slno', 'serial'].includes(clean)) return 'serialNumber';
      if (['voterid', 'votersid', 'idnumber', 'epicno', 'epic', 'voteridnumber', 'votersidnumber', 'id'].includes(clean)) return 'voterIdNumber';
      if (['name', 'votername', 'votersname'].includes(clean)) return 'name';
      if (['guardianname', 'relative', 'fathername', 'husbandname', 'guardiansname'].includes(clean)) return 'guardianName';
      if (['relation', 'guardianrelation', 'guardiansrelation'].includes(clean)) return 'guardianRelation';
      if (['age', 'voterage', 'votersage'].includes(clean)) return 'age';
      if (['housenumber', 'house', 'houseno'].includes(clean)) return 'houseNumber';
      if (['address'].includes(clean)) return 'address';
      if (['gender', 'sex'].includes(clean)) return 'gender';
      return clean;
    };
    
    const headers = rows[0].map(h => normalizeHeader(h.trim()));
    const votersData = rows.slice(1).map(row => {
      const voter: any = {};
      headers.forEach((header, index) => {
        voter[header] = row[index]?.trim() || '';
      });
      return voter;
    });

    try {
      await executeInBatches(votersData, (batch, v: any) => {
        const newVoterRef = doc(collection(db, 'users', activeElectionId, 'voters'));
        batch.set(newVoterRef, {
          ...v,
          age: parseInt(v.age) || 0,
          voted: false,
          votedFor: null
        });
      });
      alert(`Successfully imported ${votersData.length} voters`);
      setPasteData('');
      setShowPasteModal(false);
    } catch (error) {
      handleFirestoreError(error, OperationType.CREATE, 'voters');
    }
  };

  // --- Candidate Actions ---
  const handleCandidatePhotoUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    const reader = new FileReader();
    reader.onload = (event) => {
      const img = new Image();
      img.onload = () => {
        const canvas = document.createElement('canvas');
        const MAX_WIDTH = 200;
        const MAX_HEIGHT = 200;
        let width = img.width;
        let height = img.height;

        if (width > height) {
          if (width > MAX_WIDTH) {
            height *= MAX_WIDTH / width;
            width = MAX_WIDTH;
          }
        } else {
          if (height > MAX_HEIGHT) {
            width *= MAX_HEIGHT / height;
            height = MAX_HEIGHT;
          }
        }

        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        ctx?.drawImage(img, 0, 0, width, height);
        
        // Convert to base64
        const dataUrl = canvas.toDataURL('image/jpeg', 0.8);
        setCandidateForm(prev => ({ ...prev, photoUrl: dataUrl }));
      };
      img.src = event.target?.result as string;
    };
    reader.readAsDataURL(file);
  };

  const handleCandidateSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      if (editingCandidate) {
        await updateDoc(doc(db, 'users', activeElectionId, 'candidates', editingCandidate.id), candidateForm);
      } else {
        await addDoc(collection(db, 'users', activeElectionId, 'candidates'), { ...candidateForm, votes: 0 });
      }
      setEditingCandidate(null);
      setCandidateForm({ name: '', symbol: '', photoUrl: '', bio: '' });
    } catch (error) {
      handleFirestoreError(error, editingCandidate ? OperationType.UPDATE : OperationType.CREATE, 'candidates');
    }
  };

  const deleteCandidate = async (id: string) => {
    setConfirmDialog({
      isOpen: true,
      message: 'Are you sure? This will also reset votes for this candidate.',
      onConfirm: async () => {
        try {
          // Reset voters who voted for this candidate
          const votersToReset = voters.filter(v => v.votedFor === id);
          await executeInBatches(votersToReset, (batch, v: Voter) => {
            batch.update(doc(db, 'users', activeElectionId, 'voters', v.id), { voted: false, votedFor: null });
          });
          
          await deleteDoc(doc(db, 'users', activeElectionId, 'candidates', id));
          setConfirmDialog(null);
        } catch (error) {
          handleFirestoreError(error, OperationType.DELETE, `candidates/${id}`);
        }
      }
    });
  };

  const deleteAllCandidates = async () => {
    setConfirmDialog({
      isOpen: true,
      message: 'Are you absolutely sure you want to delete ALL candidates? This action cannot be undone.',
      onConfirm: async () => {
        try {
          await executeInBatches(candidates, (batch, c: Candidate) => {
            batch.delete(doc(db, 'users', activeElectionId, 'candidates', c.id));
          });
          
          const votedVoters = voters.filter(v => v.voted);
          await executeInBatches(votedVoters, (batch, v: Voter) => {
            batch.update(doc(db, 'users', activeElectionId, 'voters', v.id), { voted: false, votedFor: null });
          });
        } catch (error) {
          handleFirestoreError(error, OperationType.DELETE, 'candidates');
        }
        setConfirmDialog(null);
      }
    });
  };

  // --- QR Scanner Component ---
  const QRScanner = ({ onScan, onClose }: { onScan: (data: string) => void, onClose: () => void }) => {
    useEffect(() => {
      const scanner = new Html5QrcodeScanner(
        "qr-reader",
        { fps: 10, qrbox: { width: 250, height: 250 } },
        /* verbose= */ false
      );

      scanner.render(
        (decodedText) => {
          onScan(decodedText);
          scanner.clear();
        },
        (error) => {
          // console.warn(error);
        }
      );

      return () => {
        scanner.clear().catch(err => console.error("Failed to clear scanner", err));
      };
    }, []);

    return (
      <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4">
        <div className="bg-white rounded-xl overflow-hidden w-full max-w-md">
          <div className="p-4 border-b flex justify-between items-center">
            <h3 className="font-bold text-lg">Scan Voter QR Code</h3>
            <Button variant="ghost" size="icon" onClick={onClose}><X size={20}/></Button>
          </div>
          <div id="qr-reader" className="w-full"></div>
          <div className="p-4 text-center text-sm text-slate-500">
            Point your camera at the QR code on the voter slip.
          </div>
        </div>
      </div>
    );
  };

  // --- Voting Action ---
  const castVote = async (candidateId: string) => {
    if (!selectedVoterForVoting) return;
    if (!electionSettings.isOpen) {
      alert('The election is currently closed. No more votes can be cast.');
      return;
    }
    
    try {
      await runTransaction(db, async (transaction) => {
        const voterRef = doc(db, 'users', activeElectionId, 'voters', selectedVoterForVoting);
        const candidateRef = doc(db, 'users', activeElectionId, 'candidates', candidateId);
        
        const voterSnap = await transaction.get(voterRef);
        if (!voterSnap.exists()) throw new Error("Voter not found");
        if (voterSnap.data().voted) throw new Error("Voter already voted");
        
        transaction.update(voterRef, { voted: true, votedFor: candidateId });
        transaction.update(candidateRef, { votes: increment(1) });
      });
      
      alert('Vote cast successfully!');
      setSelectedVoterForVoting(null);
    } catch (error) {
      console.error('Error casting vote:', error);
      alert(error instanceof Error ? error.message : 'Error casting vote');
    }
  };

  if (!authReady) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-slate-50">
        <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-indigo-600"></div>
      </div>
    );
  }

  if (!activeElectionId) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-slate-50 p-4">
        <Card className="w-full max-w-md shadow-xl">
          <CardHeader className="text-center">
            {electionSettings.emblemUrl && (
              <div className="flex justify-center mb-4">
                <img src={electionSettings.emblemUrl} alt="Emblem" className="h-20 w-20 object-contain" />
              </div>
            )}
            <CardTitle className="text-2xl font-bold text-indigo-600">ElectApp_Kvs2026</CardTitle>
          </CardHeader>
          <CardContent className="space-y-6">
            <div className="text-center space-y-2">
              <p className="text-slate-600">Welcome to the Election Management System.</p>
              <p className="text-sm text-slate-500">Please log in to manage your election or access a shared election link.</p>
            </div>
            <Button onClick={handleLogin} className="w-full" size="lg">
              <LogIn className="w-5 h-5 mr-2" /> Sign In with Google
            </Button>
          </CardContent>
        </Card>
      </div>
    );
  }

  if (!isRegistered && !isAdmin) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-slate-50 p-4">
        <Card className="w-full max-w-md shadow-xl border-indigo-100">
          <CardHeader className="text-center">
            <div className="flex justify-center mb-4">
              <div className="p-4 bg-indigo-100 rounded-full text-indigo-600">
                <Smartphone className="w-12 h-12" />
              </div>
            </div>
            <CardTitle className="text-2xl font-bold text-indigo-600">Register Device</CardTitle>
            <p className="text-sm text-slate-500 mt-2">This device needs to be registered to access the voting booth.</p>
          </CardHeader>
          <CardContent>
            <form onSubmit={handleRegisterApp} className="space-y-6">
              <div className="space-y-2">
                <Label htmlFor="device-name">Device Name / Booth Name</Label>
                <Input 
                  id="device-name"
                  required 
                  placeholder="e.g. Booth 1, Tablet A, Main Hall..." 
                  value={registerName} 
                  onChange={e => setRegisterName(e.target.value)} 
                  className="text-lg py-6"
                />
              </div>
              <Button type="submit" className="w-full bg-indigo-600 hover:bg-indigo-700" size="lg">
                Register This Device
              </Button>
              <div className="text-center">
                <Button variant="ghost" size="sm" onClick={handleLogin} className="text-slate-500">
                  <LogIn className="w-4 h-4 mr-2" /> Admin Login
                </Button>
              </div>
            </form>
          </CardContent>
        </Card>
      </div>
    );
  }

  const filteredCandidates = candidates.filter(candidate => 
    (candidate.name || '').toLowerCase().includes(candidateSearchQuery.toLowerCase()) ||
    (candidate.symbol || '').toLowerCase().includes(candidateSearchQuery.toLowerCase())
  );

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 font-sans">
      {/* QR Code Modal */}
      {voterForQr && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <Card className="w-full max-w-sm shadow-xl">
            <CardHeader className="flex flex-row items-center justify-between">
              <CardTitle className="text-lg">Voter QR Code</CardTitle>
              <Button variant="ghost" size="icon" onClick={() => setVoterForQr(null)}><X className="w-4 h-4" /></Button>
            </CardHeader>
            <CardContent className="flex flex-col items-center p-6 space-y-4">
              <div className="p-4 bg-white rounded-xl border-2 border-slate-100">
                <QRCodeSVG 
                  value={JSON.stringify({
                    id: voterForQr.voterIdNumber,
                    serial: voterForQr.serialNumber,
                    name: voterForQr.name
                  })} 
                  size={200}
                />
              </div>
              <div className="text-center">
                <p className="font-bold text-lg">{voterForQr.name}</p>
                <p className="text-sm text-slate-500">ID: {voterForQr.voterIdNumber || 'N/A'}</p>
                <p className="text-sm text-slate-500">Serial: {voterForQr.serialNumber || 'N/A'}</p>
              </div>
              <Button className="w-full" onClick={() => generateVoterSlip(voterForQr)}>
                <Download className="w-4 h-4 mr-2" /> Download Slip
              </Button>
            </CardContent>
          </Card>
        </div>
      )}

      {/* Admin Registration Modal */}
      {showAdminRegistration && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <Card className="w-full max-w-md shadow-xl">
            <CardHeader className="flex flex-row items-center justify-between">
              <CardTitle>Register This Device</CardTitle>
              <Button variant="ghost" size="icon" onClick={() => setShowAdminRegistration(false)}><X className="w-4 h-4" /></Button>
            </CardHeader>
            <CardContent>
              <form onSubmit={async (e) => {
                await handleRegisterApp(e);
                setShowAdminRegistration(false);
              }} className="space-y-4">
                <div className="space-y-2">
                  <Label>Device Name</Label>
                  <Input 
                    required 
                    placeholder="e.g. Admin Tablet, My Phone..." 
                    value={registerName} 
                    onChange={e => setRegisterName(e.target.value)} 
                  />
                </div>
                <Button type="submit" className="w-full">Register Device</Button>
              </form>
            </CardContent>
          </Card>
        </div>
      )}

      {/* Navigation */}
      {confirmDialog && confirmDialog.isOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <Card className="w-full max-w-md shadow-xl">
            <CardHeader>
              <CardTitle className="text-xl">Confirm Action</CardTitle>
            </CardHeader>
            <CardContent>
              <p className="text-slate-600 mb-6">{confirmDialog.message}</p>
              <div className="flex justify-end space-x-3">
                <Button variant="outline" onClick={() => setConfirmDialog(null)}>Cancel</Button>
                <Button variant="destructive" onClick={confirmDialog.onConfirm}>Confirm</Button>
              </div>
            </CardContent>
          </Card>
        </div>
      )}
      <nav className="bg-white border-b sticky top-0 z-10">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="flex justify-between h-16">
            <div className="flex items-center space-x-2 sm:space-x-4">
              {electionSettings.emblemUrl && (
                <img src={electionSettings.emblemUrl} alt="Emblem" className="h-8 w-8 sm:h-10 sm:w-10 object-contain" />
              )}
              <h1 className="text-lg sm:text-xl font-bold text-indigo-600 truncate max-w-[120px] sm:max-w-none">ElectApp_Kvs2026</h1>
              {user && (
                <div className="hidden lg:flex items-center space-x-2 text-sm text-slate-500">
                  <span className="w-2 h-2 bg-emerald-500 rounded-full animate-pulse"></span>
                  <span>Live Database Connected</span>
                </div>
              )}
            </div>
            <div className="flex items-center space-x-4 overflow-x-auto">
              {isAdmin && (
                <Button variant={activeTab === 'dashboard' ? 'default' : 'ghost'} onClick={() => setActiveTab('dashboard')}>Dashboard</Button>
              )}
              <Button variant={activeTab === 'voters' ? 'default' : 'ghost'} onClick={() => setActiveTab('voters')}>Voters</Button>
              <Button variant={activeTab === 'candidates' ? 'default' : 'ghost'} onClick={() => setActiveTab('candidates')}>Candidates</Button>
              <Button variant={activeTab === 'voting' ? 'default' : 'ghost'} onClick={() => setActiveTab('voting')}>Voting Booth</Button>
              {isAdmin && (
                <Button variant={activeTab === 'devices' ? 'default' : 'ghost'} onClick={() => setActiveTab('devices')}>Registered Apps</Button>
              )}
              {isAdmin && (
                <Button variant={activeTab === 'settings' ? 'default' : 'ghost'} onClick={() => setActiveTab('settings')}>
                  <Settings className="w-4 h-4 mr-2" /> Settings
                </Button>
              )}
              
              <div className="w-px h-6 bg-slate-200 mx-2"></div>
              
              {user ? (
                <div className="flex items-center space-x-3">
                  <div className="hidden sm:block text-right">
                    <p className="text-xs font-bold">{user.displayName}</p>
                    <p className="text-[10px] text-slate-500">{isAdmin ? 'Administrator' : 'User'}</p>
                  </div>
                  <Button variant="ghost" size="icon" onClick={handleLogout} title="Logout">
                    <LogOut className="w-4 h-4" />
                  </Button>
                </div>
              ) : (
                <Button variant="outline" size="sm" onClick={handleLogin}>
                  <LogIn className="w-4 h-4 mr-2" /> Admin Login
                </Button>
              )}

              {deferredPrompt && (
                <Button variant="outline" className="bg-indigo-50 text-indigo-700 border-indigo-200 hover:bg-indigo-100" onClick={handleInstallApp}>
                  <Download className="w-4 h-4 mr-2" /> Install App
                </Button>
              )}
            </div>
          </div>
        </div>
      </nav>

      <main className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8">
        {/* Dashboard Tab */}
        {activeTab === 'dashboard' && stats && (
          <div className="space-y-6">
            <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
              <Card>
                <CardContent className="p-6 flex items-center space-x-4">
                  <div className="p-3 bg-blue-100 rounded-full text-blue-600"><Users size={24} /></div>
                  <div>
                    <p className="text-sm font-medium text-slate-500">Total Voters</p>
                    <h3 className="text-2xl font-bold">{stats.totalVoters}</h3>
                  </div>
                </CardContent>
              </Card>
              <Card>
                <CardContent className="p-6 flex items-center space-x-4">
                  <div className="p-3 bg-emerald-100 rounded-full text-emerald-600"><UserCheck size={24} /></div>
                  <div>
                    <p className="text-sm font-medium text-slate-500">Voted</p>
                    <h3 className="text-2xl font-bold">{stats.votedCount}</h3>
                  </div>
                </CardContent>
              </Card>
              <Card>
                <CardContent className="p-6 flex items-center space-x-4">
                  <div className="p-3 bg-rose-100 rounded-full text-rose-600"><UserX size={24} /></div>
                  <div>
                    <p className="text-sm font-medium text-slate-500">Not Voted</p>
                    <h3 className="text-2xl font-bold">{stats.notVotedCount}</h3>
                  </div>
                </CardContent>
              </Card>
            </div>

            <Card>
              <CardHeader className="flex flex-row items-center justify-between">
                <CardTitle>Election Results</CardTitle>
                <div className="flex space-x-2">
                  <Button variant="outline" size="sm" onClick={exportResultsExcel}>
                    <FileDown className="w-4 h-4 mr-2"/> Excel
                  </Button>
                  <Button variant="outline" size="sm" onClick={exportResultsPDF}>
                    <FileText className="w-4 h-4 mr-2"/> PDF
                  </Button>
                </div>
              </CardHeader>
              <CardContent>
                <div className="h-80 w-full min-w-0">
                  <ResponsiveContainer width="100%" height="100%" minWidth={0} minHeight={0}>
                    <BarChart data={stats.candidateStats}>
                      <CartesianGrid strokeDasharray="3 3" vertical={false} />
                      <XAxis dataKey="name" />
                      <YAxis />
                      <Tooltip />
                      <Bar dataKey="votes" fill="#4f46e5" radius={[4, 4, 0, 0]} />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
                
                <div className="mt-8 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                  {stats.candidateStats.map(c => (
                    <div key={c.id} className="flex items-center justify-between p-4 border rounded-lg bg-white">
                      <div>
                        <p className="font-semibold">{c.name}</p>
                        <p className="text-sm text-slate-500">Symbol: {c.symbol}</p>
                      </div>
                      <div className="text-right">
                        <p className="font-bold text-lg">{c.votes} votes</p>
                        <p className="text-sm text-slate-500">{c.percentage}%</p>
                      </div>
                    </div>
                  ))}
                </div>
              </CardContent>
            </Card>
          </div>
        )}

        {/* Voters Tab */}
        {activeTab === 'voters' && (
          <div className="space-y-6">
            <Card>
              <CardHeader className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
                <CardTitle>Manage Voters</CardTitle>
                <div className="flex flex-wrap items-center gap-2">
                  <div className="flex items-center space-x-2 mr-4">
                    <Input 
                      placeholder="Search name, ID, S.No..." 
                      value={searchQuery}
                      onChange={(e) => setSearchQuery(e.target.value)}
                      className="w-48 h-9"
                    />
                    <select 
                      className="h-9 rounded-md border border-input bg-transparent px-3 py-1 text-sm shadow-sm transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
                      value={filterStatus}
                      onChange={(e) => setFilterStatus(e.target.value as any)}
                    >
                      <option value="all">All Status</option>
                      <option value="voted">Voted</option>
                      <option value="not_voted">Not Voted</option>
                    </select>
                  </div>
                  <Button variant="outline" size="sm" onClick={exportVotersExcel}>
                    <FileDown className="w-4 h-4 mr-2"/> Export Excel
                  </Button>
                  <Button variant="outline" size="sm" onClick={exportVotersPDF}>
                    <FileText className="w-4 h-4 mr-2"/> Export PDF
                  </Button>
                  <div className="w-px h-6 bg-slate-200 mx-2 hidden sm:block"></div>
                  <Button variant="outline" size="sm" onClick={() => setShowPasteModal(true)}>
                    <ClipboardPaste className="mr-2 h-4 w-4" /> Paste Data
                  </Button>
                  <Label htmlFor="excel-upload" className="cursor-pointer inline-flex items-center justify-center whitespace-nowrap rounded-md text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring disabled:pointer-events-none disabled:opacity-50 border border-input bg-background shadow-sm hover:bg-accent hover:text-accent-foreground h-9 px-3 py-2">
                    <Upload className="mr-2 h-4 w-4" /> Import Excel/CSV/PDF
                  </Label>
                  <input id="excel-upload" type="file" accept=".xlsx, .xls, .csv, .pdf" className="hidden" onChange={handleFileUpload} />
                </div>
              </CardHeader>
              <CardContent>
                {showPasteModal && (
                  <div className="mb-8 bg-slate-50 p-4 rounded-lg border relative">
                    <Button variant="ghost" size="icon" className="absolute top-2 right-2" onClick={() => setShowPasteModal(false)}>
                      <X className="h-4 w-4" />
                    </Button>
                    <h3 className="text-lg font-semibold mb-2">Paste Excel Data</h3>
                    <p className="text-sm text-slate-500 mb-4">Copy rows from Excel including headers and paste them below. Expected headers: Serial Number, Voter ID, Name, Guardian Name, Guardian Relation, Age, House Number, Address, Gender.</p>
                    <textarea 
                      className="w-full h-40 p-3 border rounded-md text-sm font-mono mb-4 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                      placeholder="Paste your Excel data here..."
                      value={pasteData}
                      onChange={(e) => setPasteData(e.target.value)}
                    />
                    <div className="flex justify-end">
                      <Button onClick={handlePasteSubmit}>Import Pasted Data</Button>
                    </div>
                  </div>
                )}

                <form onSubmit={handleVoterSubmit} className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4 mb-8 bg-slate-50 p-4 rounded-lg border">
                  <div className="space-y-2">
                    <Label>Serial Number</Label>
                    <Input value={voterForm.serialNumber} onChange={e => setVoterForm({...voterForm, serialNumber: e.target.value})} />
                  </div>
                  <div className="space-y-2">
                    <Label>Voter ID</Label>
                    <Input value={voterForm.voterIdNumber} onChange={e => setVoterForm({...voterForm, voterIdNumber: e.target.value})} />
                  </div>
                  <div className="space-y-2">
                    <Label>Name</Label>
                    <Input required value={voterForm.name} onChange={e => setVoterForm({...voterForm, name: e.target.value})} />
                  </div>
                  <div className="space-y-2">
                    <Label>Guardian Name</Label>
                    <Input required value={voterForm.guardianName} onChange={e => setVoterForm({...voterForm, guardianName: e.target.value})} />
                  </div>
                  <div className="space-y-2">
                    <Label>Relation</Label>
                    <select 
                      className="flex h-9 w-full rounded-md border border-input bg-transparent px-3 py-1 text-sm shadow-sm transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
                      value={voterForm.guardianRelation} 
                      onChange={e => setVoterForm({...voterForm, guardianRelation: e.target.value})}
                    >
                      {GUARDIAN_RELATIONS.map(r => <option key={r} value={r}>{r}</option>)}
                    </select>
                  </div>
                  <div className="space-y-2">
                    <Label>Age</Label>
                    <Input type="number" required value={voterForm.age} onChange={e => setVoterForm({...voterForm, age: e.target.value})} />
                  </div>
                  <div className="space-y-2">
                    <Label>House Number</Label>
                    <Input value={voterForm.houseNumber} onChange={e => setVoterForm({...voterForm, houseNumber: e.target.value})} />
                  </div>
                  <div className="space-y-2 lg:col-span-2">
                    <Label>Address</Label>
                    <Input value={voterForm.address} onChange={e => setVoterForm({...voterForm, address: e.target.value})} />
                  </div>
                  <div className="space-y-2">
                    <Label>Gender</Label>
                    <select 
                      className="flex h-9 w-full rounded-md border border-input bg-transparent px-3 py-1 text-sm shadow-sm transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
                      value={voterForm.gender} 
                      onChange={e => setVoterForm({...voterForm, gender: e.target.value})}
                    >
                      <option value="Male">Male</option>
                      <option value="Female">Female</option>
                      <option value="Other">Other</option>
                    </select>
                  </div>
                  <div className="space-y-2 flex items-end">
                    <Button type="submit" className="w-full">
                      {editingVoter ? 'Update Voter' : 'Add Voter'}
                    </Button>
                    {editingVoter && (
                      <Button type="button" variant="ghost" onClick={() => {
                        setEditingVoter(null);
                        setVoterForm({ serialNumber: '', voterIdNumber: '', name: '', guardianName: '', guardianRelation: 'Father', age: '', houseNumber: '', address: '', gender: 'Male', voted: false });
                      }}>Cancel</Button>
                    )}
                  </div>
                </form>

                <div className="overflow-x-auto">
                  <table className="w-full text-sm text-left">
                    <thead className="text-xs text-slate-500 uppercase bg-slate-50">
                      <tr>
                        <th className="px-4 py-3">S.No</th>
                        <th className="px-4 py-3">Voter ID</th>
                        <th className="px-4 py-3">Name</th>
                        <th className="px-4 py-3">Guardian</th>
                        <th className="px-4 py-3">Age</th>
                        <th className="px-4 py-3">House/Address</th>
                        <th className="px-4 py-3">Gender</th>
                        <th className="px-4 py-3">Status</th>
                        <th className="px-4 py-3 text-right">Actions</th>
                      </tr>
                    </thead>
                    <tbody>
                      {filteredVoters.map(voter => (
                        <tr key={voter.id} className="border-b">
                          <td className="px-4 py-3">{voter.serialNumber}</td>
                          <td className="px-4 py-3">{voter.voterIdNumber}</td>
                          <td className="px-4 py-3 font-medium">{voter.name}</td>
                          <td className="px-4 py-3">{voter.guardianName} ({voter.guardianRelation})</td>
                          <td className="px-4 py-3">{voter.age}</td>
                          <td className="px-4 py-3">{voter.houseNumber}, {voter.address}</td>
                          <td className="px-4 py-3">{voter.gender}</td>
                          <td className="px-4 py-3">
                            <span className={`px-2 py-1 rounded-full text-xs font-medium ${voter.voted ? 'bg-emerald-100 text-emerald-700' : 'bg-rose-100 text-rose-700'}`}>
                              {voter.voted ? 'Voted' : 'Not Voted'}
                            </span>
                          </td>
                          <td className="px-4 py-3 text-right space-x-2">
                            <Button variant="ghost" size="icon" title="View QR Code" onClick={() => setVoterForQr(voter)}>
                              <QrCode className="h-4 w-4" />
                            </Button>
                            <Button variant="ghost" size="icon" title="Download Slip" onClick={() => generateVoterSlip(voter)}>
                              <Download className="h-4 w-4" />
                            </Button>
                            {isAdmin && (
                              <>
                                <Button variant="ghost" size="icon" onClick={() => {
                                  setEditingVoter(voter);
                                  setVoterForm({
                                    serialNumber: voter.serialNumber || '', voterIdNumber: voter.voterIdNumber || '',
                                    name: voter.name, guardianName: voter.guardianName, guardianRelation: voter.guardianRelation,
                                    age: voter.age?.toString() || '', houseNumber: voter.houseNumber, address: voter.address, gender: voter.gender || 'Male', voted: voter.voted === 1
                                  });
                                }}><Edit2 className="h-4 w-4" /></Button>
                                <Button variant="ghost" size="icon" className="text-rose-500" onClick={() => deleteVoter(voter.id)}><Trash2 className="h-4 w-4" /></Button>
                              </>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </CardContent>
            </Card>
          </div>
        )}

        {/* Candidates Tab */}
        {activeTab === 'candidates' && (
          <div className="space-y-6">
            <Card>
              <CardHeader className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
                <CardTitle>Manage Candidates</CardTitle>
                <div className="flex flex-wrap items-center gap-2">
                  <Label htmlFor="candidate-excel-upload" className="cursor-pointer inline-flex items-center justify-center whitespace-nowrap rounded-md text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring disabled:pointer-events-none disabled:opacity-50 border border-input bg-background shadow-sm hover:bg-accent hover:text-accent-foreground h-9 px-3 py-2">
                    <Upload className="mr-2 h-4 w-4" /> Import Excel/CSV/PDF
                  </Label>
                  <input id="candidate-excel-upload" type="file" accept=".xlsx, .xls, .csv, .pdf" className="hidden" onChange={handleCandidateFileUpload} />
                </div>
              </CardHeader>
              <CardContent>
                <form onSubmit={handleCandidateSubmit} className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-5 gap-4 mb-8 bg-slate-50 p-4 rounded-lg border items-end">
                  <div className="space-y-2">
                    <Label>Candidate Name</Label>
                    <Input required value={candidateForm.name} onChange={e => setCandidateForm({...candidateForm, name: e.target.value})} />
                  </div>
                  <div className="space-y-2">
                    <Label>Symbol/Party</Label>
                    <Input required value={candidateForm.symbol} onChange={e => setCandidateForm({...candidateForm, symbol: e.target.value})} />
                  </div>
                  <div className="space-y-2">
                    <Label>Profile Picture (Optional)</Label>
                    <div className="flex items-center space-x-2">
                      <Input type="file" accept="image/*" onChange={handleCandidatePhotoUpload} className="flex-1" />
                      {candidateForm.photoUrl && (
                        <div className="w-10 h-10 rounded-full overflow-hidden border">
                          <img src={candidateForm.photoUrl} alt="Preview" className="w-full h-full object-cover" />
                        </div>
                      )}
                    </div>
                  </div>
                  <div className="space-y-2">
                    <Label>Brief Bio (Optional)</Label>
                    <Input value={candidateForm.bio} onChange={e => setCandidateForm({...candidateForm, bio: e.target.value})} placeholder="Short description..." />
                  </div>
                  <div className="flex gap-2">
                    <Button type="submit" className="flex-1">
                      {editingCandidate ? 'Update' : 'Add'}
                    </Button>
                    {editingCandidate && (
                      <Button type="button" variant="ghost" onClick={() => {
                        setEditingCandidate(null);
                        setCandidateForm({ name: '', symbol: '', photoUrl: '', bio: '' });
                      }}>Cancel</Button>
                    )}
                  </div>
                </form>

                <div className="mb-6 flex flex-col sm:flex-row gap-4 items-center justify-between">
                  <div className="relative w-full sm:w-96">
                    <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400" />
                    <Input 
                      placeholder="Search candidates by name or symbol..." 
                      className="pl-9"
                      value={candidateSearchQuery}
                      onChange={(e) => setCandidateSearchQuery(e.target.value)}
                    />
                  </div>
                  <div className="text-sm text-slate-500">
                    Showing {filteredCandidates.length} of {candidates.length} candidates
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                  {filteredCandidates.map(candidate => (
                    <div key={candidate.id} className="flex flex-col p-4 border rounded-lg bg-white space-y-3">
                      <div className="flex items-start justify-between">
                        <div className="flex items-center space-x-3">
                          {candidate.photoUrl ? (
                            <img 
                              src={candidate.photoUrl} 
                              alt={candidate.name} 
                              className="w-12 h-12 rounded-full object-cover border"
                              referrerPolicy="no-referrer"
                            />
                          ) : (
                            <div className="w-12 h-12 rounded-full bg-slate-100 flex items-center justify-center text-slate-400 border">
                              <Users size={20} />
                            </div>
                          )}
                          <div>
                            <p className="font-semibold text-lg leading-tight">{candidate.name}</p>
                            <p className="text-sm text-slate-500">Symbol: {candidate.symbol}</p>
                          </div>
                        </div>
                        <div className="flex space-x-1">
                          {isAdmin && (
                            <>
                              <Button variant="ghost" size="icon" className="h-8 w-8" onClick={() => {
                                setEditingCandidate(candidate);
                                setCandidateForm({ 
                                  name: candidate.name, 
                                  symbol: candidate.symbol,
                                  photoUrl: candidate.photoUrl || '',
                                  bio: candidate.bio || ''
                                });
                              }}><Edit2 className="h-4 w-4" /></Button>
                              <Button variant="ghost" size="icon" className="h-8 w-8 text-rose-500" onClick={() => deleteCandidate(candidate.id)}><Trash2 className="h-4 w-4" /></Button>
                            </>
                          )}
                        </div>
                      </div>
                      {candidate.bio && (
                        <p className="text-sm text-slate-600 line-clamp-2 italic">"{candidate.bio}"</p>
                      )}
                    </div>
                  ))}
                </div>
              </CardContent>
            </Card>
          </div>
        )}

        {/* Voting Booth Tab */}
        {activeTab === 'voting' && (
          <div className="max-w-3xl mx-auto space-y-6">
            {!selectedVoterForVoting ? (
              <Card>
                <CardHeader>
                  <CardTitle className="text-center text-2xl">Select Voter</CardTitle>
                </CardHeader>
                <CardContent>
                  <div className="space-y-4">
                    <div className="flex gap-2">
                      <div className="relative flex-1">
                        <Input 
                          placeholder="Search voter by name, S.No, or ID..." 
                          className="text-lg py-6"
                          onChange={(e) => {
                            // Simple client side filter for demo
                            const term = e.target.value.toLowerCase();
                            const rows = document.querySelectorAll('.voter-row');
                            rows.forEach(row => {
                              const searchData = row.getAttribute('data-search')?.toLowerCase() || '';
                              if (searchData.includes(term)) {
                                row.classList.remove('hidden');
                              } else {
                                row.classList.add('hidden');
                              }
                            });
                          }}
                        />
                      </div>
                      <Button 
                        size="lg" 
                        className="h-auto px-6 bg-indigo-600 hover:bg-indigo-700"
                        onClick={() => setIsScanning(true)}
                      >
                        <QrCode className="mr-2 h-5 w-5" /> Scan QR
                      </Button>
                    </div>

                    {isScanning && (
                      <QRScanner 
                        onScan={(data) => {
                          try {
                            const parsed = JSON.parse(data);
                            const voterId = parsed.id;
                            const foundVoter = voters.find(v => v.voterIdNumber === voterId && !v.voted);
                            if (foundVoter) {
                              setSelectedVoterForVoting(foundVoter.id);
                              setIsScanning(false);
                            } else {
                              alert('Voter not found or already voted.');
                            }
                          } catch (err) {
                            // Try direct match if not JSON
                            const foundVoter = voters.find(v => (v.voterIdNumber === data || v.serialNumber === data) && !v.voted);
                            if (foundVoter) {
                              setSelectedVoterForVoting(foundVoter.id);
                              setIsScanning(false);
                            } else {
                              alert('Invalid QR code or voter not found.');
                            }
                          }
                        }}
                        onClose={() => setIsScanning(false)}
                      />
                    )}

                    <div className="max-h-[60vh] overflow-y-auto border rounded-lg divide-y">
                      {voters.filter(v => !v.voted).map(voter => (
                        <div 
                          key={voter.id} 
                          className="voter-row p-4 hover:bg-slate-50 cursor-pointer flex justify-between items-center"
                          data-search={`${voter.name} ${voter.serialNumber} ${voter.voterIdNumber}`}
                          onClick={() => setSelectedVoterForVoting(voter.id)}
                        >
                          <div>
                            <p className="font-bold text-lg">{voter.name} <span className="text-sm font-normal text-slate-500 ml-2">S.No: {voter.serialNumber || 'N/A'} | ID: {voter.voterIdNumber || 'N/A'}</span></p>
                            <p className="text-sm text-slate-500">{voter.guardianRelation}: {voter.guardianName} | Age: {voter.age}</p>
                          </div>
                          <Button variant="outline">Select to Vote</Button>
                        </div>
                      ))}
                      {voters.filter(v => !v.voted).length === 0 && (
                        <div className="p-8 text-center text-slate-500">
                          No eligible voters found or all have voted.
                        </div>
                      )}
                    </div>
                  </div>
                </CardContent>
              </Card>
            ) : (
              <Card className="border-indigo-200 shadow-lg">
                <CardHeader className="bg-indigo-50 border-b border-indigo-100 rounded-t-xl">
                  <div className="flex justify-between items-center">
                    <CardTitle className="text-2xl text-indigo-900">Cast Your Vote</CardTitle>
                    <Button variant="ghost" onClick={() => setSelectedVoterForVoting(null)}>Cancel</Button>
                  </div>
                  <p className="text-indigo-700">
                    Voting as: <span className="font-bold">{voters.find(v => v.id === selectedVoterForVoting)?.name}</span>
                  </p>
                </CardHeader>
                <CardContent className="p-6">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    {candidates.map(candidate => (
                      <button
                        key={candidate.id}
                        onClick={() => castVote(candidate.id)}
                        className="flex flex-col p-6 border-2 border-slate-200 rounded-xl hover:border-indigo-500 hover:bg-indigo-50 transition-all text-left group space-y-4"
                      >
                        <div className="flex items-center justify-between w-full">
                          <div className="flex items-center space-x-4">
                            {candidate.photoUrl ? (
                              <img 
                                src={candidate.photoUrl} 
                                alt={candidate.name} 
                                className="w-16 h-16 rounded-full object-cover border-2 border-white shadow-sm"
                                referrerPolicy="no-referrer"
                              />
                            ) : (
                              <div className="w-16 h-16 rounded-full bg-slate-100 flex items-center justify-center text-slate-400 border-2 border-white shadow-sm">
                                <Users size={24} />
                              </div>
                            )}
                            <div>
                              <p className="font-bold text-xl text-slate-900 group-hover:text-indigo-900 leading-tight">{candidate.name}</p>
                              <p className="text-slate-500 group-hover:text-indigo-700">Symbol: {candidate.symbol}</p>
                            </div>
                          </div>
                          <CheckCircle2 className="h-8 w-8 text-slate-200 group-hover:text-indigo-500" />
                        </div>
                        {candidate.bio && (
                          <p className="text-sm text-slate-600 italic line-clamp-3 group-hover:text-indigo-800">
                            {candidate.bio}
                          </p>
                        )}
                      </button>
                    ))}
                  </div>
                </CardContent>
              </Card>
            )}
          </div>
        )}

        {/* Devices Tab */}
        {activeTab === 'devices' && (
          <div className="space-y-6">
            <Card>
              <CardHeader>
                <CardTitle className="flex items-center gap-2"><Smartphone size={20}/> Install as App</CardTitle>
                <p className="text-sm text-slate-500">For the best experience and offline support, install this app on your device.</p>
              </CardHeader>
              <CardContent>
                {deferredPrompt ? (
                  <Button onClick={handleInstallApp} className="bg-indigo-600 hover:bg-indigo-700">
                    <Download className="mr-2 h-4 w-4" /> Install Now
                  </Button>
                ) : (
                  <div className="p-4 bg-slate-50 rounded-lg border border-slate-200 text-sm text-slate-600">
                    <p>To install this app:</p>
                    <ul className="list-disc list-inside mt-2 space-y-1">
                      <li><strong>On Chrome/Edge:</strong> Look for the install icon in the address bar or menu.</li>
                      <li><strong>On iOS (Safari):</strong> Tap the Share button and select "Add to Home Screen".</li>
                      <li><strong>On Android:</strong> Tap the menu (three dots) and select "Install app".</li>
                    </ul>
                  </div>
                )}
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle className="flex items-center gap-2"><QrCode size={20}/> Share App</CardTitle>
                <p className="text-sm text-slate-500">Scan this QR code or share the link to let students access the voting booth.</p>
              </CardHeader>
              <CardContent className="flex flex-col sm:flex-row items-center gap-6">
                <div className="bg-white p-4 rounded-lg shadow-sm border">
                  <QRCodeSVG value={appUrl} size={150} />
                </div>
                <div className="space-y-2 w-full max-w-md">
                  <Label>Direct Link</Label>
                  <div className="flex gap-2">
                    <Input readOnly value={appUrl} />
                    <Button variant="outline" onClick={() => {
                      navigator.clipboard.writeText(appUrl);
                      alert('Link copied!');
                    }}>
                      <Copy className="h-4 w-4" />
                    </Button>
                  </div>
                </div>
              </CardContent>
            </Card>

            <Card>
              <CardHeader className="flex flex-row items-center justify-between">
                <div>
                  <CardTitle>Registered Devices / Apps</CardTitle>
                  <p className="text-sm text-slate-500">Total connected apps: {registeredApps.length}</p>
                </div>
                {!isRegistered && (
                  <Button onClick={() => setShowAdminRegistration(true)} className="bg-indigo-600">
                    Register This Device
                  </Button>
                )}
              </CardHeader>
              <CardContent>
                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                  {registeredApps.map(app => (
                    <div key={app.id} className="flex items-start space-x-4 p-4 border rounded-lg bg-white relative group">
                      <Button 
                        variant="ghost" 
                        size="icon" 
                        className="absolute top-2 right-2 opacity-0 group-hover:opacity-100 transition-opacity text-rose-500"
                        onClick={() => deleteRegisteredApp(app.id)}
                      >
                        <Trash2 className="h-4 w-4" />
                      </Button>
                      <div className="p-3 bg-indigo-100 rounded-full text-indigo-600">
                        <Smartphone size={24} />
                      </div>
                      <div className="overflow-hidden pr-8">
                        <p className="font-bold text-lg truncate">{app.deviceName}</p>
                        <p className="text-xs text-slate-500">Registered: {new Date(app.registeredAt).toLocaleString()}</p>
                        <p className="text-xs text-slate-400 truncate mt-1">IP: {app.ipAddress || 'Unknown'}</p>
                        <p className="text-xs text-slate-400 truncate">Device ID: {app.deviceId || 'N/A'}</p>
                        <p className="text-xs text-slate-400 truncate mt-1" title={app.userAgent}>{app.userAgent}</p>
                      </div>
                    </div>
                  ))}
                  {registeredApps.length === 0 && (
                    <div className="col-span-full text-center p-8 text-slate-500">
                      No apps registered yet. Share the link with students to get started!
                    </div>
                  )}
                </div>
              </CardContent>
            </Card>
          </div>
        )}
        {/* Settings Tab */}
        {activeTab === 'settings' && isAdmin && (
          <div className="space-y-6 max-w-3xl mx-auto">
            <Card>
              <CardHeader>
                <CardTitle className="flex items-center gap-2">
                  <Settings className="w-5 h-5 text-indigo-600" /> Election Settings
                </CardTitle>
                <p className="text-sm text-slate-500">Configure global settings for this election.</p>
              </CardHeader>
              <CardContent className="space-y-8">
                {/* Status Control */}
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 p-4 rounded-lg border bg-slate-50">
                  <div>
                    <h3 className="font-semibold text-slate-900 flex items-center gap-2">
                      Election Status
                      <div className={`w-2.5 h-2.5 rounded-full ${electionSettings.isOpen ? 'bg-emerald-500 animate-pulse' : 'bg-rose-500'}`}></div>
                    </h3>
                    <p className="text-sm text-slate-500 mt-1">
                      {electionSettings.isOpen 
                        ? 'Voting is currently open. Voters can cast their ballots.' 
                        : 'Voting is closed. The voting booth is disabled.'}
                    </p>
                  </div>
                  <Button 
                    variant={electionSettings.isOpen ? 'destructive' : 'default'} 
                    onClick={toggleElectionStatus}
                    className="min-w-[140px]"
                  >
                    {electionSettings.isOpen ? 'Close Election' : 'Open Election'}
                  </Button>
                </div>

                {/* Emblem Upload */}
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 p-4 rounded-lg border">
                  <div>
                    <h3 className="font-semibold text-slate-900">Election Emblem</h3>
                    <p className="text-sm text-slate-500 mt-1">Upload a logo or emblem to display in the header.</p>
                  </div>
                  <div className="flex items-center gap-4">
                    {electionSettings.emblemUrl && (
                      <div className="w-12 h-12 rounded border bg-slate-50 flex items-center justify-center overflow-hidden">
                        <img src={electionSettings.emblemUrl} alt="Current Emblem" className="w-full h-full object-contain" />
                      </div>
                    )}
                    <div>
                      <Label htmlFor="emblem-upload-settings" className="cursor-pointer inline-flex items-center justify-center whitespace-nowrap rounded-md text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring disabled:pointer-events-none disabled:opacity-50 border border-input bg-white shadow-sm hover:bg-slate-100 hover:text-slate-900 h-9 px-4 py-2">
                        <Upload className="w-4 h-4 mr-2" /> {electionSettings.emblemUrl ? 'Change Emblem' : 'Upload Emblem'}
                      </Label>
                      <input id="emblem-upload-settings" type="file" accept="image/*" className="hidden" onChange={handleEmblemUpload} />
                    </div>
                  </div>
                </div>

                {/* Danger Zone */}
                <div className="p-4 rounded-lg border border-rose-200 bg-rose-50">
                  <h3 className="font-semibold text-rose-900">Danger Zone</h3>
                  <p className="text-sm text-rose-700 mt-1 mb-4">Actions here cannot be undone.</p>
                  <div className="space-y-4">
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                      <div>
                        <p className="text-sm font-medium text-rose-900">Reset All Votes</p>
                        <p className="text-xs text-rose-700">Clear all voted statuses and candidate vote counts.</p>
                      </div>
                      <Button variant="destructive" onClick={resetVotes} className="w-full sm:w-auto">
                        <RefreshCw className="w-4 h-4 mr-2" /> Reset Votes
                      </Button>
                    </div>
                    
                    <div className="h-px bg-rose-200 w-full"></div>
                    
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                      <div>
                        <p className="text-sm font-medium text-rose-900">Clear All Voters</p>
                        <p className="text-xs text-rose-700">Delete all voters from the directory.</p>
                      </div>
                      <Button variant="destructive" onClick={deleteAllVoters} className="w-full sm:w-auto">
                        <Trash2 className="w-4 h-4 mr-2" /> Clear All Voters
                      </Button>
                    </div>

                    <div className="h-px bg-rose-200 w-full"></div>
                    
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                      <div>
                        <p className="text-sm font-medium text-rose-900">Clear All Candidates</p>
                        <p className="text-xs text-rose-700">Delete all candidates and reset voter statuses.</p>
                      </div>
                      <Button variant="destructive" onClick={deleteAllCandidates} className="w-full sm:w-auto">
                        <Trash2 className="w-4 h-4 mr-2" /> Clear All Candidates
                      </Button>
                    </div>
                  </div>
                </div>
              </CardContent>
            </Card>
          </div>
        )}
      </main>
    </div>
  );
}
