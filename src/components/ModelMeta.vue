<script setup>
import { computed, ref } from 'vue'

const props = defineProps({
  doc: { type: Object, required: true },
  origDoc: { type: Object, required: true },
})

const unlockSerial = ref(false)
const imgSrc = computed(() => (props.doc.image ? `data:image/png;base64,${props.doc.image}` : ''))
const imgError = ref('')

// Replacement pictures are scaled to the original picture's size (Spektrum
// Programmer's model picture is small, about 115x113) and stored as PNG.
async function replaceImage(ev) {
  const file = ev.target.files?.[0]
  ev.target.value = ''
  if (!file) return
  imgError.value = ''
  try {
    const [w, h] = await originalSize()
    const bmp = await createImageBitmap(file)
    const canvas = document.createElement('canvas')
    canvas.width = w
    canvas.height = h
    const ctx = canvas.getContext('2d')
    const scale = Math.min(w / bmp.width, h / bmp.height)
    const dw = bmp.width * scale
    const dh = bmp.height * scale
    ctx.drawImage(bmp, (w - dw) / 2, (h - dh) / 2, dw, dh)
    props.doc.image = canvas.toDataURL('image/png').split(',')[1]
  } catch (e) {
    imgError.value = `Could not use that image: ${e.message}`
  }
}

function originalSize() {
  return new Promise((resolve) => {
    if (!props.origDoc.image) return resolve([115, 113])
    const img = new Image()
    img.onload = () => resolve([img.naturalWidth || 115, img.naturalHeight || 113])
    img.onerror = () => resolve([115, 113])
    img.src = `data:image/png;base64,${props.origDoc.image}`
  })
}

const changed = (key) => props.doc[key] !== props.origDoc[key]
</script>

<template>
  <div class="meta">
    <div class="meta-fields">
      <label class="meta-field" :class="{ changed: changed('name') }">
        <span>Model name</span>
        <input v-model="doc.name" maxlength="64" />
      </label>
      <label class="meta-field" :class="{ changed: changed('notes') }">
        <span>Notes</span>
        <textarea v-model="doc.notes" rows="4"></textarea>
      </label>
      <label class="meta-field" :class="{ changed: changed('serialNumber') }">
        <span>
          Receiver serial
          <button class="link" type="button" @click="unlockSerial = !unlockSerial">
            {{ unlockSerial ? 'lock' : 'edit' }}
          </button>
        </span>
        <input v-model="doc.serialNumber" :readonly="!unlockSerial" spellcheck="false" />
        <small v-if="unlockSerial" class="warn-text">
          The serial of the receiver this model was read from. It is not known whether Spektrum Programmer checks it
          when loading a model into a different receiver.
        </small>
      </label>
      <div class="meta-ro">
        <div><span>Device product code</span><code>{{ doc.deviceProductCode ?? '—' }}</code></div>
        <div><span>Parameter version</span><code>{{ doc.parameterVersion ?? '—' }}</code></div>
      </div>
    </div>
    <div class="meta-image" :class="{ changed: changed('image') }">
      <span>Model picture</span>
      <img v-if="imgSrc" :src="imgSrc" alt="Model picture" />
      <div v-else class="no-image">No picture</div>
      <label class="button">
        Replace…
        <input type="file" accept="image/*" hidden @change="replaceImage" />
      </label>
      <button v-if="changed('image')" type="button" @click="doc.image = origDoc.image">Restore</button>
      <small v-if="imgError" class="error-text">{{ imgError }}</small>
    </div>
  </div>
</template>
