# Gestion-tascas-offline-first
Aplicación web desarrollada en el contexto de la asignatura de Aplicaciones multiplataforma de la universidad. Consiste en un servidor express, dando acceso a una web hecha con html i css. El punto clave del codigo són sus JavaScript, junto con el service worker, que permiten acceder a la web aunque no haya conexión, almazenando los datos y sincronizarlos posteriormente.

La aplicación me ha permitido experimentar con webs offline-first, como guardar todos los .html en cache, i como usar indexedDB para guardar los datos

# Para ejecutarlo:

Tansolo hay que descargar el proyecto, y desde la carpeta principal, ejecutar el siguiente comando:
"npm start"
De esta forma, se iniciarà el servidor, y simplemente consultando la dirección donde este està activo (http://127.0.0.1:3000) desde el navedador, podremos acceder a la web
