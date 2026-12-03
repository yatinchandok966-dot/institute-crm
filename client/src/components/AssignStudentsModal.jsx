import React, { useState, useEffect } from 'react';
import { X, Search, Users, CheckCircle2, ArrowRight } from 'lucide-react';

export default function AssignStudentsModal({ isOpen, onClose, batch, allStudents, onAssign, onTransfer }) {
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedStudentIds, setSelectedStudentIds] = useState([]);
  const [mode, setMode] = useState('assign'); // 'assign' or 'transfer'

  useEffect(() => {
    if (isOpen) {
      setSelectedStudentIds([]);
      setSearchQuery('');
      setMode('assign');
    }
  }, [isOpen]);

  if (!isOpen || !batch) return null;

  // Filter students: Ignore those already in this batch
  const filteredStudents = allStudents.filter(s => {
    const isAlreadyInBatch = (s.batch || '').toLowerCase() === (batch.name || '').toLowerCase();
    const matchesSearch = 
      (s.name && s.name.toLowerCase().includes(searchQuery.toLowerCase())) ||
      (s.studentId && s.studentId.toLowerCase().includes(searchQuery.toLowerCase())) ||
      (s.phone && s.phone.includes(searchQuery));
    return !isAlreadyInBatch && matchesSearch;
  });

  const handleToggle = (id) => {
    setSelectedStudentIds(prev => 
      prev.includes(id) ? prev.filter(item => item !== id) : [...prev, id]
    );
  };

  const handleSubmit = (e) => {
    e.preventDefault();
    if (selectedStudentIds.length === 0) return;
    
    if (mode === 'assign') {
      onAssign(batch.id, selectedStudentIds);
    } else {
      // If transfer mode (single student)
      onTransfer(selectedStudentIds[0], batch.id);
    }
    onClose();
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-xs animate-in fade-in duration-150">
      <div className="bg-white rounded-xl max-w-xl w-full border border-slate-200 shadow-2xl overflow-hidden flex flex-col max-h-[90vh]">
        
        {/* Header */}
        <div className="px-6 py-4 bg-slate-900 text-white flex items-center justify-between shrink-0">
          <div className="flex items-center gap-2">
            <Users className="w-5 h-5 text-indigo-400" />
            <div>
              <h3 className="font-bold text-sm text-white">
                {mode === 'assign' ? 'Add Students to Batch' : 'Transfer Student to Batch'}
              </h3>
              <p className="text-[11px] text-slate-300">{batch.name} ({batch.batchCode || batch.id})</p>
            </div>
          </div>
          <button onClick={onClose} className="p-1 text-slate-400 hover:text-white rounded-lg">
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Mode Toggle */}
        <div className="px-6 py-3 bg-slate-50 border-b border-slate-200 flex items-center gap-2">
          <button
            onClick={() => { setMode('assign'); setSelectedStudentIds([]); }}
            className={`flex-1 py-1.5 text-xs font-bold rounded-lg transition-colors ${mode === 'assign' ? 'bg-indigo-600 text-white shadow-sm' : 'bg-white text-slate-600 border border-slate-200'}`}
          >
            Bulk Assign
          </button>
          <button
            onClick={() => { setMode('transfer'); setSelectedStudentIds([]); }}
            className={`flex-1 py-1.5 text-xs font-bold rounded-lg transition-colors ${mode === 'transfer' ? 'bg-indigo-600 text-white shadow-sm' : 'bg-white text-slate-600 border border-slate-200'}`}
          >
            Transfer Single Student
          </button>
        </div>

        {/* Search */}
        <div className="px-6 pt-4 pb-2">
          <div className="relative">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              placeholder="Search student by name, ID, or phone..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="w-full pl-9 pr-3 py-2 bg-slate-50 border border-slate-300 rounded-lg text-xs font-medium focus:outline-none focus:ring-2 focus:ring-indigo-500"
            />
          </div>
        </div>

        {/* Student List */}
        <div className="flex-1 overflow-y-auto px-6 py-2 space-y-2">
          {filteredStudents.length === 0 ? (
            <p className="text-center text-xs text-slate-400 py-6">No students found to assign.</p>
          ) : (
            filteredStudents.map(student => (
              <label 
                key={student.id} 
                className={`flex items-center justify-between p-3 rounded-xl border cursor-pointer transition-all ${
                  selectedStudentIds.includes(student.id) ? 'border-indigo-500 bg-indigo-50' : 'border-slate-200 hover:bg-slate-50'
                }`}
              >
                <div className="flex items-center gap-3">
                  <input
                    type={mode === 'assign' ? 'checkbox' : 'radio'}
                    name="studentSelection"
                    checked={selectedStudentIds.includes(student.id)}
                    onChange={() => {
                      if (mode === 'transfer') {
                        setSelectedStudentIds([student.id]);
                      } else {
                        handleToggle(student.id);
                      }
                    }}
                    className="w-4 h-4 text-indigo-600 rounded focus:ring-indigo-500"
                  />
                  <div>
                    <p className="font-bold text-slate-900 text-xs">{student.name}</p>
                    <p className="text-[10px] text-slate-500 font-mono mt-0.5">
                      {student.studentId} • Current: {student.batch || 'No Batch'}
                    </p>
                  </div>
                </div>
              </label>
            ))
          )}
        </div>

        {/* Footer */}
        <div className="px-6 py-4 bg-slate-50 border-t border-slate-200 flex items-center justify-between shrink-0">
          <span className="text-xs font-semibold text-slate-500">
            {selectedStudentIds.length} selected
          </span>
          <div className="flex items-center gap-2">
            <button onClick={onClose} className="px-4 py-2 text-xs font-bold text-slate-600 hover:bg-slate-200 rounded-lg transition-colors">
              Cancel
            </button>
            <button 
              onClick={handleSubmit}
              disabled={selectedStudentIds.length === 0}
              className="px-5 py-2 bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 text-white text-xs font-bold rounded-lg shadow-sm transition-all flex items-center gap-1.5"
            >
              {mode === 'assign' ? <CheckCircle2 className="w-4 h-4" /> : <ArrowRight className="w-4 h-4" />}
              {mode === 'assign' ? 'Assign Selected' : 'Transfer Student'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}