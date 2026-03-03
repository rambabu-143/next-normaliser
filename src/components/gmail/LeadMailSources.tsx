'use client'

import React, { useState, useEffect } from 'react';
import { AllowedSender } from '@/types/gmail';
import { PlusCircleIcon, Trash2Icon, EditIcon, CheckCircleIcon, XIcon } from '@/components/gmail/Icons';
import { allowedSendersService } from '@/services/gmail/allowedSendersService';

interface LeadMailSourcesProps {
  onSendersUpdated?: () => void;
}

const LeadMailSources: React.FC<LeadMailSourcesProps> = ({ onSendersUpdated }) => {
    const [senders, setSenders] = useState<AllowedSender[]>([]);
    const [loading, setLoading] = useState(true);
    const [newSenderLabel, setNewSenderLabel] = useState('');
    const [newSenderEmail, setNewSenderEmail] = useState('');
    const [editingId, setEditingId] = useState<string | null>(null);
    const [editLabel, setEditLabel] = useState('');
    const [editEmail, setEditEmail] = useState('');

    useEffect(() => {
        loadSenders();
    }, []);

    const loadSenders = async () => {
        setLoading(true);
        try {
            const data = await allowedSendersService.getAllowedSenders();
            setSenders(data);
        } catch (error) {
            console.error('Error loading senders:', error);
        } finally {
            setLoading(false);
        }
    };

    const handleAdd = async () => {
        if (!newSenderLabel.trim() || !newSenderEmail.trim()) {
            alert('Please enter both label and email');
            return;
        }

        if (!/\S+@\S+\.\S+/.test(newSenderEmail)) {
            alert('Please enter a valid email address');
            return;
        }

        try {
            const success = await allowedSendersService.addAllowedSender(newSenderLabel.trim(), newSenderEmail.trim());
            if (success) {
                setNewSenderLabel('');
                setNewSenderEmail('');
                await loadSenders();
                onSendersUpdated?.();
            } else {
                alert('Failed to add sender. Please try again.');
            }
        } catch (error) {
            console.error('Error adding sender:', error);
            alert('Failed to add sender. Please try again.');
        }
    };

    const handleDelete = async (id: string) => {
        if (!confirm('Are you sure you want to remove this sender?')) {
            return;
        }

        try {
            const success = await allowedSendersService.removeAllowedSender(id);
            if (success) {
                await loadSenders();
                onSendersUpdated?.();
            } else {
                alert('Failed to remove sender. Please try again.');
            }
        } catch (error) {
            console.error('Error removing sender:', error);
            alert('Failed to remove sender. Please try again.');
        }
    };

    const handleEdit = (sender: AllowedSender) => {
        setEditingId(sender.id);
        setEditLabel(sender.label);
        setEditEmail(sender.email);
    };

    const handleSaveEdit = async () => {
        if (!editLabel.trim() || !editEmail.trim()) {
            alert('Please enter both label and email');
            return;
        }

        if (!/\S+@\S+\.\S+/.test(editEmail)) {
            alert('Please enter a valid email address');
            return;
        }

        try {
            const success = await allowedSendersService.updateAllowedSender(editingId!, editLabel.trim(), editEmail.trim());
            if (success) {
                setEditingId(null);
                setEditLabel('');
                setEditEmail('');
                await loadSenders();
                onSendersUpdated?.();
            } else {
                alert('Failed to update sender. Please try again.');
            }
        } catch (error) {
            console.error('Error updating sender:', error);
            alert('Failed to update sender. Please try again.');
        }
    };

    const handleCancelEdit = () => {
        setEditingId(null);
        setEditLabel('');
        setEditEmail('');
    };

    if (loading) {
        return (
            <div>
                <h1 className="text-3xl font-bold text-gray-900 dark:text-white mb-6">Lead Mail Sources</h1>
                <div className="bg-white dark:bg-gray-800 shadow-md rounded-lg p-6">
                    <div className="text-center py-8">
                        <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-primary mx-auto"></div>
                        <p className="mt-2 text-gray-500 dark:text-gray-400">Loading allowed senders...</p>
                    </div>
                </div>
            </div>
        );
    }

    return (
        <div>
            <h1 className="text-3xl font-bold text-gray-900 dark:text-white mb-6">Lead Mail Sources</h1>
            <div className="bg-white dark:bg-gray-800 shadow-md rounded-lg p-6">
                <div className="mb-6">
                    <h2 className="text-xl font-semibold text-gray-800 dark:text-gray-200 mb-4">Add Allowed Sender</h2>
                    <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                        <div>
                            <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">
                                Label (e.g., OLX, Cars24)
                            </label>
                            <input
                                type="text"
                                value={newSenderLabel}
                                onChange={(e) => setNewSenderLabel(e.target.value)}
                                placeholder="e.g., OLX"
                                className="w-full p-2 border border-gray-300 dark:border-gray-600 rounded-md bg-gray-50 dark:bg-gray-700 text-gray-900 dark:text-white focus:ring-primary focus:border-primary"
                            />
                        </div>
                        <div>
                            <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">
                                Email Address
                            </label>
                            <input
                                type="email"
                                value={newSenderEmail}
                                onChange={(e) => setNewSenderEmail(e.target.value)}
                                placeholder="e.g., leads@cardekho.com"
                                className="w-full p-2 border border-gray-300 dark:border-gray-600 rounded-md bg-gray-50 dark:bg-gray-700 text-gray-900 dark:text-white focus:ring-primary focus:border-primary"
                            />
                        </div>
                        <div className="flex items-end">
                            <button
                                onClick={handleAdd}
                                className="w-full flex items-center justify-center px-4 py-2 bg-primary text-white rounded-md hover:bg-primary/90 disabled:opacity-50"
                                disabled={!newSenderLabel.trim() || !newSenderEmail.trim()}
                            >
                                <PlusCircleIcon className="w-5 h-5 mr-2" />
                                Add Sender
                            </button>
                        </div>
                    </div>
                </div>

                <div>
                    <h2 className="text-xl font-semibold text-gray-800 dark:text-gray-200 mb-4">
                        Allowed Senders ({senders.length})
                    </h2>
                    {senders.length === 0 ? (
                        <div className="text-center py-8 text-gray-500 dark:text-gray-400">
                            <p>No allowed senders configured.</p>
                            <p className="text-sm mt-1">Add senders above to start filtering emails.</p>
                        </div>
                    ) : (
                        <div className="divide-y divide-gray-200 dark:divide-gray-700">
                            {senders.map(sender => (
                                <div key={sender.id} className="py-4 flex justify-between items-center">
                                    {editingId === sender.id ? (
                                        <div className="flex-1 grid grid-cols-1 md:grid-cols-2 gap-4">
                                            <div>
                                                <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">
                                                    Label
                                                </label>
                                                <input
                                                    type="text"
                                                    value={editLabel}
                                                    onChange={(e) => setEditLabel(e.target.value)}
                                                    className="w-full p-2 border border-gray-300 dark:border-gray-600 rounded-md bg-gray-50 dark:bg-gray-700 text-gray-900 dark:text-white focus:ring-primary focus:border-primary"
                                                />
                                            </div>
                                            <div>
                                                <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">
                                                    Email
                                                </label>
                                                <input
                                                    type="email"
                                                    value={editEmail}
                                                    onChange={(e) => setEditEmail(e.target.value)}
                                                    className="w-full p-2 border border-gray-300 dark:border-gray-600 rounded-md bg-gray-50 dark:bg-gray-700 text-gray-900 dark:text-white focus:ring-primary focus:border-primary"
                                                />
                                            </div>
                                        </div>
                                    ) : (
                                        <div className="flex-1">
                                            <div className="flex items-center space-x-3">
                                                <div>
                                                    <p className="text-lg font-medium text-gray-900 dark:text-white">{sender.label}</p>
                                                    <p className="text-sm text-gray-500 dark:text-gray-400">{sender.email}</p>
                                                </div>
                                                <span className="px-2 py-1 text-xs font-semibold rounded-full bg-green-100 text-green-800 dark:bg-green-900 dark:text-green-200">
                                                    Active
                                                </span>
                                            </div>
                                        </div>
                                    )}
                                    
                                    <div className="flex items-center space-x-2 ml-4">
                                        {editingId === sender.id ? (
                                            <>
                                                <button
                                                    onClick={handleSaveEdit}
                                                    className="text-green-500 hover:text-green-700 dark:hover:text-green-400 p-1"
                                                    title="Save changes"
                                                >
                                                    <CheckCircleIcon className="w-5 h-5" />
                                                </button>
                                                <button
                                                    onClick={handleCancelEdit}
                                                    className="text-gray-500 hover:text-gray-700 dark:hover:text-gray-400 p-1"
                                                    title="Cancel editing"
                                                >
                                                    <XIcon className="w-5 h-5" />
                                                </button>
                                            </>
                                        ) : (
                                            <>
                                                <button
                                                    onClick={() => handleEdit(sender)}
                                                    className="text-blue-500 hover:text-blue-700 dark:hover:text-blue-400 p-1"
                                                    title="Edit sender"
                                                >
                                                    <EditIcon className="w-5 h-5" />
                                                </button>
                                                <button
                                                    onClick={() => handleDelete(sender.id)}
                                                    className="text-red-500 hover:text-red-700 dark:hover:text-red-400 p-1"
                                                    title="Remove sender"
                                                >
                                                    <Trash2Icon className="w-5 h-5" />
                                                </button>
                                            </>
                                        )}
                                    </div>
                                </div>
                            ))}
                        </div>
                    )}
                </div>

                {senders.length > 0 && (
                    <div className="mt-6 p-4 bg-blue-50 dark:bg-blue-900/20 rounded-lg">
                        <h3 className="text-sm font-medium text-blue-800 dark:text-blue-200 mb-2">
                            How it works:
                        </h3>
                        <ul className="text-sm text-blue-700 dark:text-blue-300 space-y-1">
                            <li>• Only emails from these allowed senders will be fetched from Gmail</li>
                            <li>• You can filter by specific senders in the Leads Inbox</li>
                            <li>• All other emails will be ignored for security and privacy</li>
                        </ul>
                    </div>
                )}
            </div>
        </div>
    );
};

export default LeadMailSources;

