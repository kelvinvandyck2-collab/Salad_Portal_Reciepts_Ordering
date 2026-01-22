document.addEventListener('DOMContentLoaded', function () {
    const itemsContainer = document.getElementById('sale-items-container');
    const addItemBtn = document.getElementById('add-item-btn'); // Ensure this ID exists in HTML
    const totalAmountSpan = document.getElementById('total-amount');
    const itemTemplate = document.querySelector('.sale-item-row').cloneNode(true);
    let menuItems = []; // To store the fetched menu items

    function updateTotals() {
        let totalAmount = 0;
        document.querySelectorAll('.sale-item-row').forEach(row => {
            const quantity = parseFloat(row.querySelector('.quantity').value) || 0;
            const unitPrice = parseFloat(row.querySelector('.unit-price').value) || 0;
            const itemTotal = quantity * unitPrice;
            row.querySelector('.item-total').value = itemTotal.toFixed(2);
            totalAmount += itemTotal;
        });
        totalAmountSpan.textContent = `$${totalAmount.toFixed(2)}`;
    }

    function handleProductChange(row) {
        const productSelect = row.querySelector('.product-name');
        const unitPriceInput = row.querySelector('.unit-price');
        const selectedOption = productSelect.options[productSelect.selectedIndex];
        const price = selectedOption.getAttribute('data-price');
        if (price) {
            unitPriceInput.value = parseFloat(price).toFixed(2);
            updateTotals();
        }
    }

    function attachRowListeners(row) {
        row.querySelector('.quantity').addEventListener('input', updateTotals);
        row.querySelector('.unit-price').addEventListener('input', updateTotals);
        row.querySelector('.product-name').addEventListener('change', () => handleProductChange(row));
        const removeBtn = row.querySelector('.remove-item-btn');
        removeBtn.addEventListener('click', () => {
            // Do not remove the last row
            if (itemsContainer.querySelectorAll('.sale-item-row').length > 1) {
                row.remove();
                updateTotals();
            }
        });
    }

    addItemBtn.addEventListener('click', () => {
        const newItemRow = itemTemplate.cloneNode(true);
        // Clear input values for the new row
        newItemRow.querySelector('.product-name').value = '';
        newItemRow.querySelector('.quantity').value = '1';
        newItemRow.querySelector('.unit-price').value = '';
        newItemRow.querySelector('.item-total').value = '0.00'; // Initialize to 0.00
        populateProductSelect(newItemRow.querySelector('.product-name'));
        
        itemsContainer.appendChild(newItemRow);
        attachRowListeners(newItemRow);
        newItemRow.querySelector('.product-name').focus();
    });

    // Attach listeners to the initial row
    function initializeFirstRow() {
        document.querySelectorAll('.sale-item-row').forEach(row => {
            populateProductSelect(row.querySelector('.product-name'));
            attachRowListeners(row);
        });
    }

    // Function to populate a select element with menu items
    function populateProductSelect(selectElement) {
        // Keep the first option if it's a placeholder
        const placeholder = selectElement.querySelector('option[disabled]');
        selectElement.innerHTML = '';
        if (placeholder) selectElement.appendChild(placeholder);

        menuItems.forEach(item => {
            const option = document.createElement('option');
            option.value = item.name;
            option.setAttribute('data-price', item.price);
            option.textContent = item.name;
            selectElement.appendChild(option);
        });
    }

    // Fetch menu on page load
    fetch('/api/menu')
        .then(response => response.json())
        .then(data => {
            menuItems = data;
            // After fetching, populate all existing dropdowns on the page
            document.querySelectorAll('.product-name').forEach(select => {
                populateProductSelect(select);
            });
            initializeFirstRow();
            updateTotals();
        })
        .catch(error => console.error('Error fetching menu:', error));
        
    // Handle form submission
    document.getElementById('sale-form').addEventListener('submit', function(event) {
        event.preventDefault();

        const data = {
            items: [],
            paymentMethod: document.getElementById('payment-method').value
        };

        document.querySelectorAll('.sale-item-row').forEach(row => {
            const productName = row.querySelector('.product-name').value;
            if (productName) { // Only add rows that have a product selected
                data.items.push({
                    productName: productName,
                    quantity: parseFloat(row.querySelector('.quantity').value),
                    unitPrice: parseFloat(row.querySelector('.unit-price').value)
                });
            }
        });

        if (!data.paymentMethod) {
            alert('Please select a payment method.');
            return;
        }

        fetch('/api/sales', {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
            },
            body: JSON.stringify(data),
        })
        .then(response => response.json())
        .then(result => {
            if (result.saleId) {
                // Redirect to the new receipt page with the sale ID
                window.location.href = `/receipt.html?saleId=${result.saleId}`;
            } else {
                throw new Error(result.error || 'Unknown error occurred.');
            }
        })
        .catch(error => {
            console.error('Error:', error);
            alert(`Failed to record sale: ${error.message}`);
        });
    });
});