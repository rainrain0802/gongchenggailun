const { createApp } = Vue;
const { jsPDF } = window.jspdf;

createApp({
    data() {
        return {
            currentUser: null,
            view: 'dashboard',
            mobileMenuOpen: false, // 移动端菜单状态
            
            // 数据库
            db: {
                sys_user: [],          
                material_category: [], 
                material_item: [],     
                stock_batch: [],       
                stock_transaction: []  
            },
            
            roleMap: {
                'admin': '系统管理员', 'student': '学生', 
                'teacher': '教师/PI', 'tech': '实验员', 'buyer': '采购员'
            },
            
            loginForm: { userId: null },
            searchQuery: '',
            currentCatId: null,
            
            inboundForm: { catL1: null, catL2: null, brand: '', model: '', price: 0, qty: 10 },
            outboundForm: { batchCode: '', target: null, qty: 1, project: '', usage: '' },
            lastInboundBatch: null,
            contractMsg: '',
            signaturePad: null
        }
    },
    computed: {
        filteredInventory() {
            let list = this.db.stock_batch.map(batch => {
                const item = this.db.material_item.find(i => i.id === batch.item_id);
                const cat = item ? this.db.material_category.find(c => c.id === item.category_id) : {};
                return { batch, item, cat };
            });

            if(this.currentCatId) {
                const targetIds = [this.currentCatId];
                this.db.material_category.filter(c => c.parent_id === this.currentCatId).forEach(c => targetIds.push(c.id));
                list = list.filter(row => row.item && targetIds.includes(row.item.category_id));
            }

            if(this.searchQuery) {
                const q = this.searchQuery.toLowerCase();
                list = list.filter(row => 
                    row.batch.batch_code.toLowerCase().includes(q) || 
                    (row.item && (row.item.brand.toLowerCase().includes(q) || row.item.model.toLowerCase().includes(q)))
                );
            }
            return list;
        },
        
        totalStockBatches() { return this.db.stock_batch.length; },
        
        alertList() {
            return this.filteredInventory.filter(row => 
                row.batch.quantity < (row.cat.safe_stock || 10)
            );
        },

        pendingTxns() { return this.db.stock_transaction.filter(t => t.status === 'PENDING'); },
        pendingCount() { return this.pendingTxns.length; },

        myHistory() {
            if (!this.currentUser) return [];
            return this.db.stock_transaction
                .filter(t => t.user_id === this.currentUser.id)
                .sort((a,b) => new Date(b.create_time) - new Date(a.create_time));
        },
        myUsageCount() { return this.myHistory.length; }
    },
    mounted() {
        this.initData();
    },
    methods: {
        initData() {
            const saved = localStorage.getItem('lims_mobile_db');
            if(saved) {
                this.db = JSON.parse(saved);
            } else {
                this.mockData();
                this.saveDb();
            }
            this.loginForm.userId = this.db.sys_user[0]?.id;
        },
        mockData() {
            this.db.sys_user = [
                { id: 1, name: 'Admin', role: 'admin' },
                { id: 2, name: '张同学', role: 'student' },
                { id: 3, name: '李教授', role: 'teacher' },
                { id: 4, name: '王采购', role: 'buyer' },
                { id: 5, name: '陈实验员', role: 'tech' }
            ];
            this.db.material_category = [
                { id: 10, parent_id: null, name: '化学试剂', safe_stock: 0 },
                { id: 11, parent_id: 10, name: '无机酸', safe_stock: 20, unit: '瓶' },
                { id: 12, parent_id: 10, name: '有机溶剂', safe_stock: 50, unit: 'L' },
                { id: 20, parent_id: null, name: '耗材配件', safe_stock: 0 },
                { id: 21, parent_id: 20, name: '玻璃仪器', safe_stock: 10, unit: '个' }
            ];
            this.db.material_item = [
                { id: 101, category_id: 11, brand: '国药', model: '硫酸 98%', unit_price: 45 },
                { id: 201, category_id: 21, brand: '蜀牛', model: '烧杯 500ml', unit_price: 15 }
            ];
            this.db.stock_batch = [
                { id: 1001, item_id: 101, batch_code: 'BATCH-INIT-001', quantity: 50 },
                { id: 2001, item_id: 201, batch_code: 'BATCH-INIT-002', quantity: 5 }
            ];
            this.db.stock_transaction = [
                { id: 1, batch_id: 1001, user_id: 2, txn_type: 'OUT', qty: 2, project_no: 'STU-001', create_time: '2025/5/1 10:00:00', status: 'COMPLETED' },
                { id: 2, batch_id: 2001, user_id: 3, txn_type: 'OUT', qty: 1, project_no: 'TEA-PROJ', create_time: '2025/5/2 14:00:00', status: 'COMPLETED' }
            ];
        },
        saveDb() { localStorage.setItem('lims_mobile_db', JSON.stringify(this.db)); },
        
        login() { this.currentUser = this.db.sys_user.find(u => u.id === this.loginForm.userId); },
        logout() { 
            this.currentUser = null; 
            this.mobileMenuOpen = false; 
        },

        getSubCats(parentId) { return this.db.material_category.filter(c => c.parent_id === parentId); },
        getCatItemCount(catId) {
            const itemIds = this.db.material_item.filter(i => i.category_id === catId).map(i => i.id);
            return this.db.stock_batch.filter(b => itemIds.includes(b.item_id)).length;
        },
        getItemNameByBatch(batchId) {
            const batch = this.db.stock_batch.find(b => b.id === batchId);
            if(!batch) return '未知';
            const item = this.db.material_item.find(i => i.id === batch.item_id);
            return item ? `${item.brand} ${item.model}` : '未知';
        },
        getBatchCode(batchId) {
            const b = this.db.stock_batch.find(x => x.id === batchId);
            return b ? b.batch_code : '-';
        },
        getUserName(uid) {
            const u = this.db.sys_user.find(x => x.id === uid);
            return u ? u.name : '-';
        },
        getTxnAmount(txn) {
            const batch = this.db.stock_batch.find(b => b.id === txn.batch_id);
            if(!batch) return 0;
            const item = this.db.material_item.find(i => i.id === batch.item_id);
            return (item.unit_price * txn.qty).toFixed(2);
        },

        // 入库
        submitInbound() {
            let item = this.db.material_item.find(i => 
                i.category_id === this.inboundForm.catL2 && 
                i.brand === this.inboundForm.brand && 
                i.model === this.inboundForm.model
            );
            
            if(!item) {
                item = {
                    id: Date.now(),
                    category_id: this.inboundForm.catL2,
                    brand: this.inboundForm.brand,
                    model: this.inboundForm.model,
                    unit_price: this.inboundForm.price
                };
                this.db.material_item.push(item);
            }
            const code = 'BATCH-' + Date.now();
            const newBatch = {
                id: Date.now() + 1,
                item_id: item.id,
                batch_code: code,
                quantity: this.inboundForm.qty
            };
            this.db.stock_batch.unshift(newBatch);
            this.saveDb();
            this.lastInboundBatch = { code: code };
            this.$nextTick(() => {
                document.getElementById('qrcode').innerHTML = "";
                new QRCode(document.getElementById("qrcode"), { text: code, width: 100, height: 100 });
            });
        },

        // 领用
        goToOutbound(batch) {
            this.view = 'outbound';
            this.outboundForm.batchCode = batch.batch_code;
            this.scanBatch();
            this.mobileMenuOpen = false; // 手机端点跳转后关闭菜单
        },
        scanBatch() {
            const b = this.db.stock_batch.find(x => x.batch_code === this.outboundForm.batchCode);
            if(b) {
                const item = this.db.material_item.find(i => i.id === b.item_id);
                this.outboundForm.target = { ...item, ...b };
                this.$nextTick(() => {
                    if(!this.signaturePad) this.signaturePad = new SignaturePad(document.getElementById('signaturePad'));
                });
            } else {
                alert('批次未找到');
            }
        },
        clearSign() { if(this.signaturePad) this.signaturePad.clear(); },
        
        submitOutbound() {
            const { target, qty, project, usage } = this.outboundForm;
            if(qty > target.quantity) return alert('库存不足');
            if(this.signaturePad.isEmpty()) return alert('请签名');
            
            const total = qty * target.unit_price;
            const needsApproval = total > 500;
            
            const txn = {
                id: Date.now(),
                batch_id: target.id,
                user_id: this.currentUser.id,
                txn_type: needsApproval ? 'APPLY' : 'OUT',
                qty: qty,
                project_no: project,
                usage: usage,
                create_time: new Date().toLocaleString(),
                status: needsApproval ? 'PENDING' : 'APPROVED'
            };
            this.db.stock_transaction.push(txn);
            
            if(!needsApproval) {
                const batch = this.db.stock_batch.find(b => b.id === target.id);
                batch.quantity -= qty;
                alert('领用成功');
            } else {
                alert('金额超过 ¥500，已提交教师审批');
            }
            this.saveDb();
            this.view = 'dashboard';
            this.outboundForm = { batchCode: '', target: null, qty: 1 };
        },
        
        // 审批
        approveTxn(txnId, approve) {
            const txn = this.db.stock_transaction.find(t => t.id === txnId);
            if(approve) {
                const batch = this.db.stock_batch.find(b => b.id === txn.batch_id);
                if(batch.quantity >= txn.qty) {
                    batch.quantity -= txn.qty;
                    txn.status = 'APPROVED';
                    txn.txn_type = 'OUT';
                    alert('审批通过');
                } else {
                    alert('库存不足');
                }
            } else {
                txn.status = 'REJECTED';
            }
            this.saveDb();
        },

        // 导出
        downloadBackup() {
            const s = JSON.stringify(this.db);
            const blob = new Blob([s], {type: 'application/json'});
            const url = URL.createObjectURL(blob);
            const a = document.createElement('a'); a.href = url; a.download = 'backup.json';
            a.click();
        },
        exportMyHistory(type) {
            if(type === 'excel') {
                const data = this.myHistory.map(t => ({
                    "Time": t.create_time, 
                    "Item": this.getItemNameByBatch(t.batch_id),
                    "Qty": t.qty,
                    "Status": t.status
                }));
                const ws = XLSX.utils.json_to_sheet(data);
                const wb = XLSX.utils.book_new();
                XLSX.utils.book_append_sheet(wb, ws, "History");
                XLSX.writeFile(wb, `${this.currentUser.name}_History.xlsx`);
            } else {
                const doc = new jsPDF();
                doc.text(`${this.currentUser.name} - Personal History`, 10, 10);
                const rows = this.myHistory.map(t => [t.create_time, this.getItemNameByBatch(t.batch_id), t.qty.toString()]);
                doc.autoTable({ head:[['Time','Item','Qty']], body: rows });
                doc.save("History.pdf");
            }
        },
        exportPurchasePlan() {
            const data = this.alertList.map(r => ({
                "Item": r.item.brand + " " + r.item.model,
                "Current Stock": r.batch.quantity,
                "Safe Stock": r.cat.safe_stock,
                "To Buy": r.cat.safe_stock * 2
            }));
            const ws = XLSX.utils.json_to_sheet(data);
            const wb = XLSX.utils.book_new();
            XLSX.utils.book_append_sheet(wb, ws, "Plan");
            XLSX.writeFile(wb, "PurchasePlan.xlsx");
        },
        exportFullReport() {
            const data = this.db.stock_transaction
                .filter(t => t.txn_type === 'OUT' && t.status === 'APPROVED')
                .map(t => {
                    const b = this.db.stock_batch.find(x => x.id === t.batch_id);
                    const i = this.db.material_item.find(x => x.id === b.item_id);
                    const u = this.db.sys_user.find(x => x.id === t.user_id);
                    return {
                        "Date": t.create_time,
                        "Project": t.project_no,
                        "User": u.name,
                        "Item": i.brand + " " + i.model,
                        "Price": i.unit_price,
                        "Qty": t.qty,
                        "Total": i.unit_price * t.qty
                    };
                });
            const ws = XLSX.utils.json_to_sheet(data);
            const wb = XLSX.utils.book_new();
            XLSX.utils.book_append_sheet(wb, ws, "Report");
            XLSX.writeFile(wb, "SemesterReport.xlsx");
        }
    }
}).mount('#app');